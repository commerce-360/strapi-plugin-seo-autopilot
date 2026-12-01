/**
 * JSON routes behind the React admin pages: `view` returns a page's data, `action` runs a button or form.
 */
import type { PluginContext } from "emdash";
import { errorMessage } from "./lib/http";
import { PROVIDERS } from "./lib/providers";
import { loadSettings, SECRET_KEYS, TEXT_KEYS } from "./lib/settings";
import { queryAll, store } from "./lib/store";
import { loadActionData, nextActions } from "./services/actions";
import { DEFAULT_SECTIONS, MAX_SECTIONS } from "./services/ai-writer";
import { currentSpend } from "./services/budget";
import { competitorDomains } from "./services/dataforseo";
import { runDigest } from "./services/digest";
import { ga4LiveUsers, googleToken, gscEnabled, ga4Enabled } from "./services/google";
import { crawlStep, healthKey, inspectStep, runOnPage, speedStep } from "./services/health";
import { listCompetitors, OVERVIEW_KEY, refreshOverview, removeCompetitor, saveCompetitor } from "./services/insights";
import { enqueue, runNextStep, startAudit } from "./services/jobs";
import { checkRanks } from "./services/ranks";
import { describeCluster, refreshVisibility, runResearch, VISIBILITY_KEY } from "./services/research";
import { statusKey } from "./services/scheduler";
import { CRON, ensureSchedules, type TaskName } from "./services/schedules";
import { checkSetup, type Check } from "./services/setup-check";
import { DAILY_KEY, GSC_KEY, syncAnalytics, syncSearchConsole, VIEWS_KEY } from "./services/sync";
import type { Health, Tasks, ViewName, Views } from "./views";
import type { AiVisibility, ArticleFormat, DailyTotal, HealthSummary, Keyword, Overview, QuerySnapshot, PageViews } from "./types";

interface ActionInput {
	action_id: string;
	value: unknown;
	values: Record<string, unknown>;
}

const FORMATS: ArticleFormat[] = ["article", "how-to", "comparison", "list"];
const SUGGESTED_KEY = "research:suggested";

export interface ActionResult {
	type: "success" | "error" | "info";
	message: string;
	/** Competitor to show after the action. */
	domain?: string;
	/** Results of the setup check. */
	checks?: Check[];
}

const record = (value: unknown): Record<string, unknown> =>
	value && typeof value === "object" ? (value as Record<string, unknown>) : {};

/** Data cached for a previous domain is not shown. */
async function cachedOverview(ctx: PluginContext) {
	const [{ targetDomain }, cached] = await Promise.all([loadSettings(ctx), ctx.kv.get<Overview>(OVERVIEW_KEY)]);
	return cached?.domain === targetDomain ? cached : null;
}

async function health(ctx: PluginContext): Promise<Health> {
	const [onpage, crawl, speed] = await Promise.all(
		(["onpage", "crawl", "speed"] as const).map((level) => ctx.kv.get<HealthSummary>(healthKey(level))),
	);
	return { onpage: onpage ?? null, crawl: crawl ?? null, speed: speed ?? null };
}

async function tasks(ctx: PluginContext): Promise<Tasks> {
	const names = Object.keys(CRON) as TaskName[];
	const values = await Promise.all(names.map((name) => ctx.kv.get<Tasks[TaskName]>(statusKey(name))));
	return Object.fromEntries(names.flatMap((name, i) => (values[i] ? [[name, values[i]]] : [])));
}

function distribution(positions: number[]): [string, number][] {
	const band = (min: number, max: number) => positions.filter((p) => p >= min && p < max).length;
	return [
		["Top 3", band(0.1, 3.5)],
		["4-10", band(3.5, 10.5)],
		["11-20", band(10.5, 20.5)],
		["21+", band(20.5, Infinity)],
	];
}

const loaders: { [K in ViewName]: (ctx: PluginContext) => Promise<Views[K]> } = {
	overview: async (ctx) => {
		const [settings, data, daily, domain, summaries, views] = await Promise.all([
			loadSettings(ctx),
			loadActionData(ctx),
			ctx.kv.get<DailyTotal[]>(DAILY_KEY),
			cachedOverview(ctx),
			health(ctx),
			ctx.kv.get<PageViews>(VIEWS_KEY),
		]);
		const checked = data.posts.filter((p) => p.data.tracking && p.data.aiOverview);
		return {
			gsc: gscEnabled(settings),
			ga4: ga4Enabled(settings),
			// Numbers cached for another property are not shown.
			views: ga4Enabled(settings) && views?.property === settings.ga4PropertyId ? views.daily : null,
			daily: daily ?? [],
			distribution: distribution(data.queries.map((q) => q.position)),
			actions: nextActions(data),
			health: summaries,
			domain,
			competitors: data.competitors,
			ai: {
				cited: checked.filter((p) => p.data.aiOverview!.cited).length,
				shown: checked.filter((p) => p.data.aiOverview!.present).length,
				checked: checked.length,
			},
		};
	},
	/** Asked for on its own, and repeatedly, so a slow or failing GA4 never holds up the overview. */
	live: async (ctx) => {
		const settings = await loadSettings(ctx);
		if (!ga4Enabled(settings)) return { users: null };
		return { users: await ga4LiveUsers(ctx, settings, await googleToken(ctx, settings)) };
	},
	performance: async (ctx) => {
		const db = store(ctx);
		const [settings, synced, pages, queries, posts, guidelines, status] = await Promise.all([
			loadSettings(ctx),
			ctx.kv.get<{ at: string }>(GSC_KEY),
			db.pages.query({ orderBy: { clicks: "desc" }, limit: 100 }),
			db.queries.query({ orderBy: { clicks: "desc" }, limit: 100 }),
			queryAll(db.tracked, { orderBy: { createdAt: "desc" } }, 300),
			db.guidelines.query({ orderBy: { createdAt: "desc" }, limit: 30 }),
			tasks(ctx),
		]);
		return {
			gsc: gscEnabled(settings),
			ga4: ga4Enabled(settings),
			syncedAt: synced?.at ?? "",
			pages: pages.items.map((r) => r.data),
			queries: queries.items.map((r) => r.data),
			posts,
			guidelines: guidelines.items,
			tasks: status,
		};
	},
	research: async (ctx) => {
		const db = store(ctx);
		const [settings, research, queries, competitors, domain, suggested, visibility] = await Promise.all([
			loadSettings(ctx),
			db.research.query({ orderBy: { createdAt: "desc" }, limit: 10 }),
			queryAll(db.queries),
			listCompetitors(ctx),
			cachedOverview(ctx),
			ctx.kv.get<Views["research"]["suggested"]>(SUGGESTED_KEY),
			ctx.kv.get<AiVisibility>(VISIBILITY_KEY),
		]);
		const ranking = new Map<string, QuerySnapshot>(queries.map((r) => [r.data.query.toLowerCase(), r.data]));
		const seen = new Set<string>();
		// Newest research wins when two have a topic of the same name.
		const topics = research.items.flatMap(({ id, data }) =>
			(data.clusters ?? []).flatMap((cluster, i) => {
				const name = cluster.name.toLowerCase();
				if (seen.has(name)) return [];
				seen.add(name);
				return [describeCluster(cluster, `${id}|${i}`, ranking)];
			}),
		);
		const { targetDomain, locationCode, languageCode } = settings;
		return {
			research: research.items[0] ?? null,
			topics: topics.sort((a, b) => b.volume - a.volume),
			competitors,
			domain,
			suggested: suggested ?? [],
			visibility,
			targetDomain,
			locationCode,
			languageCode,
		};
	},
	writer: async (ctx) => {
		const [jobs, spend, settings] = await Promise.all([
			store(ctx).jobs.query({ orderBy: { createdAt: "desc" }, limit: 10 }),
			currentSpend(ctx),
			loadSettings(ctx),
		]);
		return {
			// Only what the page shows: section text and fetched pages stay on the server.
			jobs: jobs.items.map(({ id, data }) => {
				const { serp: _, pages: __, blocks: ___, cluster: ____, ...job } = data;
				return { id, data: job };
			}),
			spend,
			budgetUsd: settings.budgetUsd,
			budgetTokens: settings.budgetTokens,
		};
	},
	health: async (ctx) => {
		const db = store(ctx);
		const [summaries, issues, status, posts] = await Promise.all([health(ctx), queryAll(db.issues, {}, 900), tasks(ctx), queryAll(db.tracked)]);
		return {
			summaries,
			issues,
			tasks: status,
			inspected: {
				indexed: posts.filter((p) => p.data.index?.indexed).length,
				notIndexed: posts.filter((p) => p.data.index && !p.data.index.indexed).length,
				pending: posts.filter((p) => !p.data.index).length,
			},
		};
	},
	/** Secrets never leave the server: the page only learns whether each one is stored. */
	settings: async (ctx) => {
		const [settings, spend] = await Promise.all([loadSettings(ctx), currentSpend(ctx)]);
		const { dataforseoLogin, dataforseoPassword, tregToken, llmApiKey, gscServiceAccount, pagespeedKey, mailflareKey, ...values } = settings;
		const preset = PROVIDERS[values.llmProvider];
		const writerDefault = preset.writerModel === preset.model ? values.llmModel : preset.writerModel;
		return {
			values: {
				...values,
				llmModel: values.llmModel === preset.model ? "" : values.llmModel,
				writerModel: values.writerModel === writerDefault ? "" : values.writerModel,
			},
			saved: {
				dataforseoLogin: Boolean(dataforseoLogin),
				dataforseoPassword: Boolean(dataforseoPassword),
				tregToken: Boolean(tregToken),
				llmApiKey: Boolean(llmApiKey),
				gscServiceAccount: Boolean(gscServiceAccount),
				pagespeedKey: Boolean(pagespeedKey),
				mailflareKey: Boolean(mailflareKey),
			},
			spend,
		};
	},
	activity: async (ctx) => ({ tasks: await tasks(ctx) }),
};

export async function view(ctx: PluginContext, input: unknown) {
	const name = String(record(input).name ?? "");
	if (!Object.hasOwn(loaders, name)) throw new Error("Unknown view");
	await ensureSchedules(ctx);
	return loaders[name as ViewName](ctx);
}

/** Returns true when the stored AI key was removed because it belongs to another endpoint. */
async function saveSettings(ctx: PluginContext, values: Record<string, unknown>): Promise<boolean> {
	const before = await loadSettings(ctx);
	const writes: Promise<void>[] = [];
	for (const key of SECRET_KEYS) {
		const value = values[key];
		if (typeof value === "string" && value.trim()) writes.push(ctx.settings.set(key, value.trim()));
	}
	for (const key of TEXT_KEYS) {
		const value = values[key];
		if (typeof value === "string") writes.push(ctx.settings.set(key, value.trim()));
	}
	const location = Number(values.locationCode);
	if (Number.isInteger(location) && location > 0) writes.push(ctx.settings.set("locationCode", location));
	for (const key of ["budgetUsd", "budgetTokens", "digestDay"]) {
		if (values[key] === undefined) continue;
		const amount = Number(values[key]);
		if (Number.isFinite(amount) && amount >= -1) writes.push(ctx.settings.set(key, amount));
	}
	await Promise.all(writes);
	// A key is never sent to a different provider or address than the one it was saved for.
	const after = await loadSettings(ctx);
	const moved = before.llmProvider !== after.llmProvider || before.llmBaseUrl !== after.llmBaseUrl;
	const typed = typeof values.llmApiKey === "string" && values.llmApiKey.trim();
	if (!moved || typed || !before.llmApiKey) return false;
	await ctx.settings.set("llmApiKey", "");
	return true;
}

/** Queue a draft for the first keyword, with the others as its cluster. */
async function writeFrom(ctx: PluginContext, cluster: Keyword[], keyword = cluster[0]!.keyword): Promise<void> {
	await enqueue(ctx, { kind: "draft", keyword, cluster: cluster.slice(0, 12) });
}

async function handle(ctx: PluginContext, input: ActionInput): Promise<ActionResult> {
	const db = store(ctx);
	const { values } = input;
	const value = typeof input.value === "string" ? input.value : "";
	const done = (message: string, type: ActionResult["type"] = "success"): ActionResult => ({ type, message });
	const queued = () => done("Draft job queued. Progress is on the Writer page.");
	const post = async () => {
		const found = await db.tracked.get(value);
		if (!found) throw new Error("That post is no longer listed");
		return found;
	};

	switch (input.action_id) {
		case "save_settings": {
			const keyRemoved = await saveSettings(ctx, values);
			await ensureSchedules(ctx);
			return keyRemoved ? done("Settings saved. Enter the API key for the new AI provider.", "info") : done("Settings saved");
		}
		case "check_setup":
			return { ...done("Setup checked", "info"), checks: await checkSetup(ctx, value) };
		case "digest_send":
			return done(await runDigest(ctx, true), "info");

		case "overview_refresh":
			await refreshOverview(ctx);
			return done("Domain data updated");
		case "sync_now":
			return done(await syncSearchConsole(ctx), "info");
		case "ga4_now":
			return done(await syncAnalytics(ctx), "info");

		case "track":
		case "untrack": {
			const found = await post();
			const tracking = input.action_id === "track";
			if (tracking && !found.keyword) return done("Set a keyword for this post first", "info");
			await db.tracked.put(value, { ...found, tracking, taskId: "", lastCheckedAt: tracking ? "" : found.lastCheckedAt });
			return done(tracking ? "Tracking daily" : "Tracking stopped");
		}
		case "set_keyword": {
			const found = await post();
			const keyword = String(values.keyword ?? "").trim().toLowerCase().slice(0, 200);
			if (!keyword) return done("Enter a keyword", "info");
			await db.tracked.put(value, { ...found, keyword, keywordManual: true, history: [], position: null, delta7: null, delta30: null, aiOverview: undefined, taskId: "", lastCheckedAt: "" });
			return done("Keyword saved");
		}
		case "check_ranks":
			return done(await checkRanks(ctx), "info");
		case "inspect": {
			// Move it to the front of the queue and inspect now.
			await db.tracked.put(value, { ...(await post()), inspectedAt: "" });
			return done(await inspectStep(ctx, 1), "info");
		}
		case "inspect_batch":
			return done(await inspectStep(ctx), "info");
		case "audit": {
			const found = await post();
			if (!found.keyword) return done("Set a keyword for this post first", "info");
			await startAudit(ctx, value, found);
			return done("Refresh audit queued. Progress is on the Writer page.");
		}
		case "delete_guideline":
			await db.guidelines.delete(value);
			return done("Guideline removed");

		case "onpage_run":
			return done(await runOnPage(ctx));
		case "crawl_run":
			return done(await crawlStep(ctx, true), "info");
		case "speed_run":
			return done(await speedStep(ctx, true), "info");

		case "writer_start": {
			const keyword = String(values.keyword ?? "").trim().slice(0, 200);
			if (!keyword) return done("Enter a target keyword", "info");
			const format = FORMATS.find((f) => f === values.format) ?? "article";
			const sections = Math.min(Number(values.sections) || DEFAULT_SECTIONS, MAX_SECTIONS);
			const notes = String(values.notes ?? "").trim().slice(0, 1000);
			await enqueue(ctx, { kind: "draft", keyword, format, sections, notes });
			return queued();
		}
		case "writer_step":
			return done(await runNextStep(ctx), "info");
		case "retry_job": {
			const job = await db.jobs.get(value);
			if (job) await db.jobs.put(value, { ...job, status: "queued", attempts: 0, error: "", lockedUntil: 0, updatedAt: new Date().toISOString() });
			return done("Job queued again");
		}
		case "cancel_job": {
			const job = await db.jobs.get(value);
			// A paused job is locked too, but it is not running.
			if (job && job.lockedUntil > Date.now() && !job.error) return done("A step is running. Try again shortly.", "info");
			await db.jobs.delete(value);
			return done("Job cancelled");
		}

		case "research_run": {
			const query = String(values.query ?? "").trim().slice(0, 300);
			if (!query) return done("Enter a keyword or URL", "info");
			await runResearch(ctx, query);
			return done("Research complete");
		}
		case "write_topic": {
			const [id, index] = value.split("|");
			const cluster = (id ? await db.research.get(id) : null)?.clusters?.[Number(index)];
			if (!cluster) return done("Run the research again", "info");
			await writeFrom(ctx, cluster.keywords, cluster.name);
			return queued();
		}
		case "competitor_add": {
			const domain = await saveCompetitor(ctx, String(values.domain ?? value));
			return { ...done("Competitor updated"), domain };
		}
		case "competitor_suggest": {
			const suggested = await competitorDomains(ctx, await loadSettings(ctx));
			await ctx.kv.set(SUGGESTED_KEY, suggested);
			return done(`Found ${suggested.length} domain(s)`);
		}
		case "competitor_remove":
			await removeCompetitor(ctx, value);
			return done("Competitor removed");
		case "competitor_refresh":
			await saveCompetitor(ctx, value);
			return done("Competitor updated");
		case "write_gap": {
			const [domain, index] = value.split("|");
			const competitor = (await listCompetitors(ctx)).find((c) => c.domain === domain);
			const chosen = competitor?.gap[Number(index)];
			if (!competitor || !chosen) return done("Refresh this competitor", "info");
			const words = new Set(chosen.keyword.split(" ").filter((w) => w.length > 3));
			const related = competitor.gap.filter((k) => k !== chosen && k.keyword.split(" ").some((w) => words.has(w)));
			await writeFrom(ctx, [chosen, ...related]);
			return queued();
		}
		case "visibility_refresh":
			await refreshVisibility(ctx);
			return done("AI visibility updated");
		default:
			return done("Unknown action", "error");
	}
}

export async function action(ctx: PluginContext, input: unknown): Promise<ActionResult> {
	const { action_id, value, values } = record(input);
	try {
		return await handle(ctx, { action_id: String(action_id ?? ""), value, values: record(values) });
	} catch (error) {
		return { type: "error", message: errorMessage(error).slice(0, 300) };
	}
}
