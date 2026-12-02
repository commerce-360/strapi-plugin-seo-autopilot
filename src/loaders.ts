/** The data behind each admin page. Reads storage only; nothing here calls a billed API. */
import type { PluginContext } from "emdash";
import { countBands, folderTotals, intentTotals, isBranded, movers, pageTotals } from "./lib/keywords";
import { PROVIDERS } from "./lib/providers";
import { loadSettings } from "./lib/settings";
import { upcomingSlots } from "./lib/slots";
import { queryAll, store } from "./lib/store";
import { currentSpend } from "./services/budget";
import { ga4Enabled, ga4LiveUsers, googleToken, gscEnabled } from "./services/google";
import { healthKey, LINKS_KEY } from "./services/health";
import { readHistory } from "./services/history";
import { listCompetitors, OVERVIEW_KEY } from "./services/insights";
import { lastRefresh, loadKeywords } from "./services/keywords";
import { kpis } from "./services/kpis";
import { readLists } from "./services/lists";
import { findOpportunities, loadOpportunityData } from "./services/opportunities";
import { readPosts, readWeights } from "./services/autopilot";
import { readQueue } from "./services/queue";
import { getProfile, readKeywordScores, RELEARN_AFTER, readScores } from "./services/profile";
import { citationRate, citedDomains, readPrompts } from "./services/prompts";
import { readBacklinks } from "./services/backlinks";
import { describeCluster, VISIBILITY_KEY } from "./services/research";
import { statusKey } from "./services/scheduler";
import { CRON, type TaskName } from "./services/schedules";
import { readSetup, setupSteps } from "./services/setup";
import { DAILY_KEY, GSC_KEY, VIEWS_KEY } from "./services/sync";
import type { AiVisibility, DailyTotal, HealthSummary, LinkNode, Overview, PageViews, QuerySnapshot, Settings, TrackedPost } from "./types";
import type { Health, LinkedPage, Suggestion, Tasks, ViewName, Views } from "./views";

export const SUGGESTED_KEY = "research:suggested";

/** Data cached for a previous domain is not shown. */
async function cachedOverview(ctx: PluginContext, s: Settings) {
	const cached = await ctx.kv.get<Overview>(OVERVIEW_KEY);
	return cached?.domain === s.targetDomain ? cached : null;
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

const history = (ctx: PluginContext, s: Settings) => readHistory(ctx, { gsc: s.gscSiteUrl, dfs: s.targetDomain });

function aiOverviewRate(posts: { data: TrackedPost }[]) {
	const checked = posts.filter((p) => p.data.tracking && p.data.aiOverview);
	return {
		checked: checked.length,
		answered: checked.filter((p) => p.data.aiOverview!.present).length,
		cited: checked.filter((p) => p.data.aiOverview!.cited).length,
	};
}

const loaders: { [K in ViewName]: (ctx: PluginContext) => Promise<Views[K]> } = {
	overview: async (ctx) => {
		const s = await loadSettings(ctx);
		const [data, profile, daily, domain, summaries, rows, setup] = await Promise.all([
			loadOpportunityData(ctx, s),
			getProfile(ctx),
			ctx.kv.get<DailyTotal[]>(DAILY_KEY),
			cachedOverview(ctx, s),
			health(ctx),
			history(ctx, s),
			readSetup(ctx),
		]);
		// Keyword-only records are not posts.
		const published = profile ? data.posts.filter((p) => p.data.entryId && p.data.createdAt > profile.updatedAt).length : 0;
		// Search Console numbers are real, so they are preferred over DataForSEO's estimate.
		const hasGsc = data.queries.length > 0;
		const latest = (source: "gsc" | "dfs") => rows.filter((r) => r.source === source).at(-1);
		const source = hasGsc ? "gsc" : data.rows.length || domain ? "dfs" : null;
		const totals = kpis(daily ?? []);
		const estimate = domain?.history.at(-1);
		const backlinks = data.backlinks;
		return {
			setupFinished: Boolean(setup.finishedAt || setup.exitedAt),
			profile: profile ?? null,
			newPosts: published >= RELEARN_AFTER ? published : 0,
			targetDomain: s.targetDomain,
			health: summaries,
			issues: {
				errors: data.issues.filter((i) => i.severity === "error").length,
				warnings: data.issues.filter((i) => i.severity === "warning").length,
			},
			keywords: {
				source,
				total: hasGsc ? (latest("gsc")?.keywords ?? data.queries.length) : (estimate?.keywords ?? latest("dfs")?.keywords ?? data.rows.length),
				traffic: hasGsc ? (totals?.current.clicks ?? 0) : (estimate?.traffic ?? 0),
				history: rows,
				...movers(data.rows),
				intents: intentTotals(data.rows),
			},
			ai: {
				tracked: aiOverviewRate(data.posts),
				google: citationRate(data.prompts, "google"),
				chatgpt: citationRate(data.prompts, "chatgpt"),
				domains: citedDomains(data.prompts).slice(0, 5),
			},
			competitors: data.competitors.map(({ domain, history, commonCount, gapCount }) => ({ domain, history, commonCount, gapCount })),
			domain,
			...(backlinks
				? { backlinks: backlinks.updatedAt ? { summary: backlinks.summary, monthly: backlinks.monthly, updatedAt: backlinks.updatedAt } : null }
				: {}),
			opportunities: findOpportunities(data).map((list) => ({ ...list, items: list.items.slice(0, 5) })),
		};
	},
	setup: async (ctx) => {
		const s = await loadSettings(ctx);
		const state = await readSetup(ctx);
		const [steps, settings, profile, competitors, data, scores] = await Promise.all([
			setupSteps(ctx, state),
			loaders.settings(ctx),
			getProfile(ctx),
			loaders.competitors(ctx),
			loadOpportunityData(ctx, s),
			readKeywordScores(ctx),
		]);
		const opportunities = findOpportunities(data);
		const subjects = (rule: "low_hanging" | "easy_win") =>
			(opportunities.find((l) => l.rule === rule)?.items ?? []).flatMap((item) => item.keywords).slice(0, 8);
		const queries = [...data.queries].sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions).slice(0, 15);
		const brands = [...s.brandTerms, ...(profile?.brandTerms ?? [])];
		const suggestions = new Map<string, Suggestion>();
		const suggest = (keywords: string[], from: Suggestion["from"]) => {
			for (const text of keywords) {
				const keyword = text.trim().toLowerCase();
				if (!keyword || suggestions.has(keyword) || suggestions.size >= 40) continue;
				suggestions.set(keyword, { keyword, from: isBranded(keyword, brands) ? "Brand" : from, score: scores[keyword] ?? null });
			}
		};
		suggest(brands.slice(0, 8), "Brand");
		suggest([...(profile?.seedKeywords ?? []), ...(profile?.products ?? [])], "Product");
		suggest([...subjects("low_hanging"), ...subjects("easy_win")], "Opportunity");
		suggest(queries.map((q) => q.query), "Search Console");
		return {
			steps,
			finished: Boolean(state.finishedAt),
			settings,
			profile: profile ?? null,
			competitors,
			suggestions: [...suggestions.values()].sort((a, b) => (b.score ?? -1) - (a.score ?? -1)),
			tracked: data.posts.filter((p) => p.data.tracking).map((p) => p.data.keyword.toLowerCase()),
		};
	},
	opportunities: async (ctx) => {
		const s = await loadSettings(ctx);
		const [data, refreshed, audit, scores, profile] = await Promise.all([
			loadOpportunityData(ctx, s),
			lastRefresh(ctx),
			ctx.kv.get<HealthSummary>(healthKey("onpage")),
			readKeywordScores(ctx),
			getProfile(ctx),
		]);
		const external = [...data.ideas, ...data.competitors.flatMap((c) => c.gap)];
		return {
			lists: findOpportunities(data),
			unscored: s.llmApiKey && profile ? new Set(external.map((k) => k.keyword.toLowerCase()).filter((k) => scores[k] === undefined)).size : 0,
			gsc: gscEnabled(s),
			keywordsAt: refreshed?.domain === s.targetDomain ? refreshed.at : "",
			auditAt: audit?.updatedAt ?? "",
		};
	},
	keywords: async (ctx) => {
		const s = await loadSettings(ctx);
		const db = store(ctx);
		const [queries, pages, posts, research, lists, profile, refreshed, status, months, scores] = await Promise.all([
			queryAll(db.queries),
			queryAll(db.pages),
			queryAll(db.tracked, { orderBy: { createdAt: "desc" } }, 300),
			db.research.query({ orderBy: { createdAt: "desc" }, limit: 10 }),
			readLists(ctx),
			getProfile(ctx),
			lastRefresh(ctx),
			tasks(ctx),
			history(ctx, s),
			readKeywordScores(ctx),
		]);
		const snapshots = queries.map((r) => r.data);
		const rows = await loadKeywords(ctx, s, snapshots);
		const totals = pageTotals(rows, pages.map((r) => r.data));
		const ranking = new Map<string, QuerySnapshot>(snapshots.map((q) => [q.query.toLowerCase(), q]));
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
		return {
			gsc: gscEnabled(s),
			rows,
			scores,
			pages: totals.slice(0, 300),
			folders: folderTotals(totals),
			history: months,
			posts,
			tasks: status,
			refreshedAt: refreshed?.domain === s.targetDomain ? refreshed.at : "",
			research: research.items[0] ?? null,
			topics: topics.sort((a, b) => b.volume - a.volume),
			pillars: profile?.pillars ?? [],
			lists,
			targetDomain: s.targetDomain,
			locationCode: s.locationCode,
			languageCode: s.languageCode,
		};
	},
	competitors: async (ctx) => {
		const s = await loadSettings(ctx);
		const [competitors, domain, suggested, profile, backlinks, scores] = await Promise.all([
			listCompetitors(ctx),
			cachedOverview(ctx, s),
			ctx.kv.get<{ domain: string; shared: number }[]>(SUGGESTED_KEY),
			getProfile(ctx),
			s.backlinks ? readBacklinks(ctx, s) : null,
			readScores(ctx),
		]);
		const taken = new Set([s.targetDomain, ...competitors.map((c) => c.domain)]);
		const candidates = new Map<string, number | null>((suggested ?? []).map((c) => [c.domain, c.shared]));
		// Candidates the profile named come without a shared keyword count.
		for (const domain of profile?.competitors ?? []) if (!candidates.has(domain)) candidates.set(domain, null);
		return {
			competitors,
			domain,
			suggested: [...candidates]
				.filter(([d]) => !taken.has(d))
				.map(([domain, shared]) => ({ domain, shared, score: scores[domain] ?? null }))
				.sort((a, b) => (b.score ?? -1) - (a.score ?? -1)),
			scores,
			targetDomain: s.targetDomain,
			intersect: s.backlinks ? (backlinks?.intersect ?? []) : null,
		};
	},
	visibility: async (ctx) => {
		const [s, prompts, mentions, profile, status] = await Promise.all([
			loadSettings(ctx),
			readPrompts(ctx),
			ctx.kv.get<AiVisibility>(VISIBILITY_KEY),
			getProfile(ctx),
			tasks(ctx),
		]);
		return {
			prompts: prompts.items,
			auto: prompts.auto,
			google: citationRate(prompts.items, "google"),
			chatgpt: citationRate(prompts.items, "chatgpt"),
			domains: citedDomains(prompts.items).slice(0, 30),
			mentions,
			targetDomain: s.targetDomain,
			hasProfile: Boolean(profile),
			tasks: status,
		};
	},
	backlinks: async (ctx) => {
		const s = await loadSettings(ctx);
		return { enabled: s.backlinks, direct: s.dataforseoVia === "direct", data: s.backlinks ? await readBacklinks(ctx, s) : null };
	},
	/** Asked for on its own, and repeatedly, so a slow or failing GA4 never holds up the page. */
	live: async (ctx) => {
		const settings = await loadSettings(ctx);
		if (!ga4Enabled(settings)) return { users: null };
		return { users: await ga4LiveUsers(ctx, settings, await googleToken(ctx, settings)) };
	},
	performance: async (ctx) => {
		const db = store(ctx);
		const s = await loadSettings(ctx);
		const [synced, pages, queries, posts, guidelines, status, daily, views, domain] = await Promise.all([
			ctx.kv.get<{ at: string }>(GSC_KEY),
			db.pages.query({ orderBy: { clicks: "desc" }, limit: 100 }),
			queryAll(db.queries),
			queryAll(db.tracked, { orderBy: { createdAt: "desc" } }, 300),
			db.guidelines.query({ orderBy: { createdAt: "desc" }, limit: 30 }),
			tasks(ctx),
			ctx.kv.get<DailyTotal[]>(DAILY_KEY),
			ctx.kv.get<PageViews>(VIEWS_KEY),
			cachedOverview(ctx, s),
		]);
		const all = queries.map((r) => r.data);
		return {
			gsc: gscEnabled(s),
			ga4: ga4Enabled(s),
			syncedAt: synced?.at ?? "",
			// Numbers cached for another property are not shown.
			views: ga4Enabled(s) && views?.property === s.ga4PropertyId ? views.daily : null,
			daily: daily ?? [],
			bands: countBands(all.map((q) => q.position)),
			domain,
			pages: pages.items.map((r) => r.data),
			queries: all.sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions).slice(0, 100),
			posts: posts.filter((p) => p.data.entryId),
			guidelines: guidelines.items,
			tasks: status,
		};
	},
	queue: async (ctx) => {
		const [queue, posts, weights] = await Promise.all([readQueue(ctx), readPosts(ctx), readWeights(ctx)]);
		const { jobs } = store(ctx);
		const found = await Promise.all(
			queue.sent.filter((item) => item.jobId).map(async (item) => [item.jobId, await jobs.get(item.jobId)] as const),
		);
		return {
			queue,
			posts,
			weights,
			slots: queue.paused ? [] : upcomingSlots(queue.days, queue.hour, Math.max(queue.items.length, 1)),
			jobs: Object.fromEntries(
				found.flatMap(([id, job]) => (job ? [[id, { status: job.status, draft: job.draft, result: job.result, error: job.error }]] : [])),
			),
		};
	},
	writer: async (ctx) => {
		const db = store(ctx);
		const [jobs, spend, settings, posts, profile] = await Promise.all([
			db.jobs.query({ orderBy: { createdAt: "desc" }, limit: 10 }),
			currentSpend(ctx),
			loadSettings(ctx),
			queryAll(db.tracked, {}, 300),
			getProfile(ctx),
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
			posts: posts.filter((p) => p.data.entryId).map(({ id, data }) => ({ id, title: data.title, keyword: data.keyword })),
			hasProfile: Boolean(profile),
		};
	},
	health: async (ctx) => {
		const db = store(ctx);
		const [summaries, issues, status, tracked, nodes] = await Promise.all([
			health(ctx),
			queryAll(db.issues, {}, 900),
			tasks(ctx),
			queryAll(db.tracked),
			ctx.kv.get<LinkNode[]>(LINKS_KEY),
		]);
		const posts = tracked.filter((p) => p.data.entryId);
		const inbound = new Map<string, number>();
		for (const node of nodes ?? []) {
			for (const path of node.out) if (path !== node.path) inbound.set(path, (inbound.get(path) ?? 0) + 1);
		}
		const linked: LinkedPage[] = (nodes ?? []).map(({ path, title, collection, id }) => ({ path, title, collection, id, inbound: inbound.get(path) ?? 0 }));
		return {
			summaries,
			issues,
			tasks: status,
			inspected: {
				indexed: posts.filter((p) => p.data.index?.indexed).length,
				notIndexed: posts.filter((p) => p.data.index && !p.data.index.indexed).length,
				pending: posts.filter((p) => !p.data.index).length,
			},
			links: {
				most: [...linked].sort((a, b) => b.inbound - a.inbound).filter((p) => p.inbound).slice(0, 20),
				orphans: linked.filter((p) => !p.inbound && p.path !== "/"),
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
	nav: async (ctx) => ({ backlinks: (await loadSettings(ctx)).backlinks }),
};

export const isViewName = (name: string): name is ViewName => Object.hasOwn(loaders, name);

export const loadView = (ctx: PluginContext, name: ViewName) => loaders[name](ctx);
