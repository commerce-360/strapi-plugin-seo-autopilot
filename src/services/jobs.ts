/**
 * Long work split into steps, one per invocation, because each must finish within about 30s.
 * Steps run from cron every minute or from the dashboard's "Run next step" button.
 */
import type { PluginContext } from "emdash";
import { bodyToText } from "../lib/blocks";
import { createDraft, findBodyField, getEntry, SUMMARY_FIELDS } from "../lib/content";
import { errorMessage, RateLimitError } from "../lib/http";
import { loadSettings } from "../lib/settings";
import { newId, now, store } from "../lib/store";
import type { Job, Keyword, Settings, TrackedPost } from "../types";
import { ensureSchedules } from "./schedules";
import { writeBrief, writeSection } from "./ai-writer";
import { competitorUrls, pageOutlines, serp } from "./treg";
import { collectWriterEvidence } from "./writer-evidence";
import { BudgetError } from "./budget";
import { analyzePost } from "./learning-loop";

const LOCK_MS = 60_000;
const MAX_ATTEMPTS = 3;
export async function enqueue(
	ctx: PluginContext,
	input: Pick<Job, "kind" | "keyword" | "postKey" | "format" | "sections" | "notes" | "holdBrief" | "imagePrompts"> & { cluster?: Keyword[] },
	requestId?: string,
): Promise<string> {
	const id = requestId ?? newId();
	const jobs = store(ctx).jobs;
	const job: Job = {
		...input,
		cluster: input.cluster ?? [],
		status: "queued",
		step: "serp",
		attempts: 0,
		lockedUntil: 0,
		createdAt: now(),
		updatedAt: now(),
	};
	if (requestId) await jobs.compareAndSet(id, null, job);
	else await jobs.put(id, job);
	await ensureSchedules(ctx);
	return id;
}

async function advance(ctx: PluginContext, s: Settings, job: Job, id: string): Promise<Job> {
	switch (job.step) {
		case "serp":
			return { ...job, serp: await serp(ctx, s, job.keyword), step: "pages" };
		case "pages": {
			const pages = await pageOutlines(ctx, s, competitorUrls(job.serp!, s));
			return { ...job, pages, step: job.kind === "draft" ? "brief" : "analyze" };
		}
		case "brief": {
			const { links, evidence } = await collectWriterEvidence(ctx, s, job);
			const result = await writeBrief(ctx, s, { ...job, links }, evidence);
			const sources = [...new Map([...evidence, ...(job.pages ?? [])]
				.filter(({ url }) => /^https?:\/\//i.test(url) || /^\/(?![\/\\])/.test(url))
				.map(({ url, title }) => [url, { url, title }])).values()];
			return { ...job, ...result, sources, blocks: [], section: 0, step: "write", status: job.holdBrief ? "brief_ready" : "queued" };
		}
		case "write": {
			const index = job.section ?? 0;
			const blocks = [...(job.blocks ?? []), ...(await writeSection(ctx, s, job, index))];
			const done = index + 1 >= job.brief!.outline.length;
			return { ...job, blocks, section: index + 1, step: done ? "save" : "write" };
		}
		case "save": {
			const key = `writer-draft:${id}`;
			let draft = await ctx.kv.get<NonNullable<Job["draft"]> & { slug?: string | null }>(key);
			if (!draft && job.draft) draft = job.draft;
			if (!draft) {
				const created = await createDraft(ctx, s.draftCollection, job.brief!, job.blocks!);
				draft = { collection: s.draftCollection, ...created };
				await ctx.kv.set(key, draft);
			}
			// Remembered so publishing this draft tracks the right keyword.
			await ctx.kv.set(`keyword:${draft.collection}:${draft.id}`, job.keyword);
			return {
				...job,
				status: "done",
				draft: { collection: draft.collection, id: draft.id },
				result: `Draft saved: ${draft.slug ?? draft.id}`,
			};
		}
		case "analyze": {
			const [collection, entryId] = job.postKey!.split(":") as [string, string];
			const entry = await getEntry(ctx, collection, entryId);
			const schema = await ctx.schema!.getCollection(collection);
			if (!schema) throw new Error(`Collection "${collection}" does not exist`);
			const summary = SUMMARY_FIELDS.map((f) => entry.data[f]).find((v) => typeof v === "string");
			await analyzePost(ctx, s, {
				postKey: job.postKey!,
				keyword: job.keyword,
				title: String(entry.data.title ?? ""),
				description: String(summary ?? ""),
				body: bodyToText(entry.data[findBodyField(schema).slug]),
				serp: job.serp!,
				pages: job.pages ?? [],
			});
			return { ...job, status: "done", result: "Proposal ready in the entry's SEO Autopilot panel" };
		}
	}
}

/** Run one step of the job that has waited longest. */
export async function runNextStep(ctx: PluginContext): Promise<string> {
	const { jobs } = store(ctx);
	const { items } = await jobs.query({ where: { status: "queued" }, orderBy: { updatedAt: "asc" }, limit: 5 });
	const candidate = items.find((item) => item.data.lockedUntil < Date.now());
	if (!candidate) return items.length ? "A step is already running" : "No jobs waiting";

	const current = await jobs.getVersioned(candidate.id);
	if (!current || current.value.status !== "queued" || current.value.lockedUntil >= Date.now()) return "Job was taken";
	const claim = await jobs.compareAndSet(candidate.id, current.revision, {
		...current.value,
		lockedUntil: Date.now() + LOCK_MS,
		processing: true,
		// Counted up front so a step killed by the time limit still counts.
		attempts: current.value.attempts + 1,
		updatedAt: now(),
	});
	if (!claim.applied) return "Job was taken";
	const job = { ...current.value, attempts: current.value.attempts + 1 };

	if (job.attempts > MAX_ATTEMPTS) {
		await jobs.put(candidate.id, { ...job, status: "failed", processing: false, lockedUntil: 0, error: job.error || "Step timed out", updatedAt: now() });
		return "Job failed after repeated attempts";
	}
	try {
		const next = await advance(ctx, await loadSettings(ctx), job, candidate.id);
		await jobs.put(candidate.id, { ...next, attempts: 0, error: "", processing: false, lockedUntil: 0, updatedAt: now() });
		return next.result ?? `Finished step "${job.step}"`;
	} catch (error) {
		// A rate limit or a spent budget pauses the job without using up a try.
		const pause = error instanceof RateLimitError ? error.retryAfterSeconds * 1000 : error instanceof BudgetError ? 3_600_000 : 0;
		const limited = pause > 0;
		const attempts = limited ? job.attempts - 1 : job.attempts;
		await jobs.put(candidate.id, {
			...job,
			attempts,
			status: attempts >= MAX_ATTEMPTS ? "failed" : "queued",
			error: errorMessage(error),
			processing: false,
			lockedUntil: limited ? Date.now() + pause : 0,
			updatedAt: now(),
		});
		ctx.log.warn("SEO job step failed", { step: job.step, error: errorMessage(error) });
		return errorMessage(error);
	}
}

export async function startAudit(ctx: PluginContext, postKey: string, post: TrackedPost): Promise<string> {
	return enqueue(ctx, { kind: "audit", keyword: post.keyword, postKey });
}
