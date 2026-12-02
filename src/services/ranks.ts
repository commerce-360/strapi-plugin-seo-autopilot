/** Daily SERP position for opted-in keywords, through the DataForSEO Standard queue. */
import type { PluginContext } from "emdash";
import { pagePath } from "../lib/format";
import { errorMessage, RateLimitError } from "../lib/http";
import { loadSettings } from "../lib/settings";
import { now, store } from "../lib/store";
import type { RankPoint, Serp, Settings, TrackedPost } from "../types";
import { hasDataForSeo, postSerpTasks, readySerpTasks, serpTask } from "./dataforseo";

const DAY = 86_400_000;
/** Depth of the SERP checked. A post below this counts as unranked. Higher costs more. */
export const DEPTH = 50;
const UNRANKED = DEPTH + 1;
const BATCH = 50;
/** Tasks collected per run, to stay inside the time limit. */
const COLLECT = 5;
/** Tasks asked for per run when there is no ready list (Treg). */
const ASK = 10;
/** A task still not ready after this long is given up and posted again. */
const STALE_MS = DAY;

/** Positive delta means the post moved up. */
export function delta(history: RankPoint[], days: number, today = Date.now()): number | null {
	const latest = history.at(-1);
	const cutoff = new Date(today - days * DAY).toISOString().slice(0, 10);
	const baseline = history.findLast((point) => point.date <= cutoff);
	if (!latest || !baseline) return null;
	if (latest.position === null && baseline.position === null) return 0;
	return (baseline.position ?? UNRANKED) - (latest.position ?? UNRANKED);
}

export function applySerp(post: TrackedPost, results: Serp, s: Settings, at = now()): TrackedPost {
	const ours = results.organic.filter((r) => r.domain === s.targetDomain);
	// Prefer this post's own URL. Another page of the site ranking does not count. A keyword
	// tracked without a post counts our best result.
	const match = post.url ? ours.find((r) => pagePath(r.url) === pagePath(post.url)) : ours[0];
	const date = at.slice(0, 10);
	const history = [...post.history.filter((p) => p.date !== date), { date, position: match?.rank ?? null }].slice(-60);
	const cited = results.aiOverview?.domains.some((d) => d === s.targetDomain || d.endsWith(`.${s.targetDomain}`));
	return {
		...post,
		history,
		position: match?.rank ?? null,
		delta7: delta(history, 7),
		delta30: delta(history, 30),
		aiOverview: { present: Boolean(results.aiOverview), cited: Boolean(cited) },
		taskId: "",
		lastError: "",
		lastCheckedAt: at,
	};
}

async function collect(ctx: PluginContext, s: Settings): Promise<number> {
	const { tracked } = store(ctx);
	const { items } = await tracked.query({ where: { taskId: { gt: "" } }, limit: 100 });
	if (!items.length) return 0;
	const ready = s.dataforseoVia === "treg" ? null : await readySerpTasks(ctx, s);
	// Without a ready list the oldest tasks, the likeliest to be done, are asked for first.
	if (!ready) items.sort((a, b) => (a.data.taskPostedAt ?? "").localeCompare(b.data.taskPostedAt ?? ""));
	let collected = 0;
	let asked = 0;
	for (const { id, data } of items) {
		if (collected >= COLLECT || (!ready && asked >= ASK)) break;
		const stale = Date.now() - Date.parse(data.taskPostedAt ?? "") > STALE_MS;
		// A task leaves the ready list once fetched, so an old one is asked for directly.
		if (ready && !ready.has(data.taskId!) && !stale) continue;
		asked++;
		try {
			const results = await serpTask(ctx, s, data.taskId!);
			if (!results) {
				if (stale) await tracked.put(id, { ...data, taskId: "", lastError: "Rank task expired" });
				continue;
			}
			await tracked.put(id, applySerp(data, results, s));
			collected++;
		} catch (error) {
			if (error instanceof RateLimitError) throw error;
			await tracked.put(id, { ...data, taskId: "", lastError: errorMessage(error), lastCheckedAt: now() });
		}
	}
	return collected;
}

/** Post tasks for keywords not checked for `minAgeHours`. */
async function post(ctx: PluginContext, s: Settings, minAgeHours: number): Promise<number> {
	const { tracked } = store(ctx);
	const { items } = await tracked.query({
		where: { tracking: true, lastCheckedAt: { lt: new Date(Date.now() - minAgeHours * 3_600_000).toISOString() } },
		orderBy: { lastCheckedAt: "asc" },
		limit: 100,
	});
	const due = items.filter(({ data }) => !data.taskId && data.keyword).slice(0, BATCH);
	if (!due.length) return 0;
	const posted = await postSerpTasks(ctx, s, due.map(({ id, data }) => ({ tag: id, keyword: data.keyword })), DEPTH);
	for (const { id, data } of due) {
		const result = posted.get(id);
		if (!result) continue;
		await tracked.put(
			id,
			result.id
				? { ...data, taskId: result.id, taskPostedAt: now() }
				: { ...data, lastError: result.error, lastCheckedAt: now() },
		);
	}
	return [...posted.values()].filter((r) => r.id).length;
}

export async function checkRanks(ctx: PluginContext, { minAgeHours = 22 } = {}): Promise<string> {
	const s = await loadSettings(ctx);
	if (!s.targetDomain || !hasDataForSeo(s)) return "Add DataForSEO credentials, and a site URL in the CMS settings";
	const collected = await collect(ctx, s);
	const posted = await post(ctx, s, minAgeHours);
	return `Collected ${collected} rank check(s), queued ${posted}`;
}
