/**
 * DataForSEO v3, called directly or through Treg, which relays the same paths and bodies.
 * Calls are billed; the cost of each response goes into the spend ledger.
 */
import type { PluginContext } from "emdash";
import { cleanText } from "../lib/blocks";
import { errorMessage, RateLimitError, requestJson, ServiceError, setCooldown } from "../lib/http";
import type { AiVisibility, Keyword, MonthMetrics, PageOutline, Serp, Settings } from "../types";
import { checkBudget, recordSpend } from "./budget";

const BASE = "https://api.dataforseo.com/v3";
const TREG_BASE = "https://treg.to/call/dataforseo";
const SERVICE = "DataForSEO";

interface Task<T> {
	id?: string;
	status_code: number;
	status_message: string;
	data?: { tag?: string };
	result: T[] | null;
}

interface Envelope<T> {
	status_code: number;
	status_message: string;
	cost?: number;
	tasks?: Task<T>[];
}

/** Whether the chosen connection has its credentials. */
export const hasDataForSeo = (s: Settings): boolean =>
	s.dataforseoVia === "treg" ? Boolean(s.tregToken) : Boolean(s.dataforseoLogin && s.dataforseoPassword);

/** Where to send a request, with the credentials of that connection only. */
function connection(s: Settings): { base: string; headers: Record<string, string> } {
	if (!hasDataForSeo(s)) {
		const needs = s.dataforseoVia === "treg" ? "the Treg token" : "the login and API password";
		throw new ServiceError(SERVICE, `add ${needs} in Settings`);
	}
	if (s.dataforseoVia === "treg") return { base: TREG_BASE, headers: { "X-Treg-Token": s.tregToken } };
	const bytes = new TextEncoder().encode(`${s.dataforseoLogin}:${s.dataforseoPassword}`);
	return { base: BASE, headers: { Authorization: `Basic ${btoa(String.fromCharCode(...bytes))}` } };
}

/** POST with a body, GET without one. Returns the whole envelope after rate limit and account errors. */
async function send<T>(ctx: PluginContext, settings: Settings, path: string, tasks?: object[], free = false) {
	const { base, headers } = connection(settings);
	// Reading results already paid for is always allowed.
	if (!free && tasks) await checkBudget(ctx, settings, "usd");
	const body = await requestJson<Envelope<T>>(ctx, SERVICE, `${base}${path}`, {
		method: tasks ? "POST" : "GET",
		headers: { ...headers, "Content-Type": "application/json" },
		...(tasks ? { body: JSON.stringify(tasks) } : {}),
	});
	// GET responses repeat the cost of the task that was already recorded when posted.
	if (tasks) await recordSpend(ctx, { usd: body.cost });
	const codes = [body.status_code, body.tasks?.[0]?.status_code];
	// 40202: rate limit per minute. 40209: too many simultaneous requests.
	if (codes.includes(40202) || codes.includes(40209)) return setCooldown(ctx, SERVICE, 60);
	if (body.status_code !== 20000) throw new ServiceError(SERVICE, `${body.status_code} ${body.status_message}`);
	return body;
}

async function results<T>(ctx: PluginContext, settings: Settings, path: string, task?: object): Promise<T[]> {
	const result = (await send<T>(ctx, settings, path, task ? [task] : undefined)).tasks?.[0];
	if (result?.status_code !== 20000) {
		throw new ServiceError(SERVICE, `${result?.status_code ?? 0} ${result?.status_message ?? "no task in the response"}`);
	}
	return result.result ?? [];
}

const call = async <T>(ctx: PluginContext, settings: Settings, path: string, task?: object): Promise<T | null> =>
	(await results<T>(ctx, settings, path, task))[0] ?? null;

const locale = (s: Settings) => ({ location_code: s.locationCode, language_code: s.languageCode });

interface KeywordData {
	keyword: string;
	keyword_info?: { search_volume?: number | null };
	keyword_properties?: { keyword_difficulty?: number | null };
	search_intent_info?: { main_intent?: string | null };
}

const toKeyword = (item: KeywordData): Keyword => ({
	keyword: item.keyword,
	volume: item.keyword_info?.search_volume ?? null,
	difficulty: item.keyword_properties?.keyword_difficulty ?? null,
	intent: item.search_intent_info?.main_intent ?? null,
});

export async function keywordSuggestions(ctx: PluginContext, s: Settings, seed: string): Promise<Keyword[]> {
	const result = await call<{ seed_keyword_data?: KeywordData | null; items?: KeywordData[] | null }>(
		ctx,
		s,
		"/dataforseo_labs/google/keyword_suggestions/live",
		{
			keyword: seed,
			...locale(s),
			include_seed_keyword: true,
			limit: 25,
			order_by: ["keyword_info.search_volume,desc"],
		},
	);
	const items = [...(result?.seed_keyword_data ? [result.seed_keyword_data] : []), ...(result?.items ?? [])];
	return items.map(toKeyword);
}

type Intersection = { total_count?: number; items?: { keyword_data: KeywordData }[] | null };

/**
 * Keywords `competitor` ranks for. With `shared` false: ones the target domain does not rank for.
 */
async function intersection(ctx: PluginContext, s: Settings, competitor: string, shared: boolean, limit: number) {
	if (!s.targetDomain) throw new ServiceError(SERVICE, "set the site URL in the CMS settings");
	const result = await call<Intersection>(ctx, s, "/dataforseo_labs/google/domain_intersection/live", {
		target1: competitor,
		target2: s.targetDomain,
		intersections: shared,
		...locale(s),
		limit,
		order_by: ["keyword_data.keyword_info.search_volume,desc"],
	});
	return { total: result?.total_count ?? 0, keywords: (result?.items ?? []).map((item) => toKeyword(item.keyword_data)) };
}

export const contentGap = (ctx: PluginContext, s: Settings, competitor: string, limit = 25) =>
	intersection(ctx, s, competitor, false, limit);

/** Keywords both domains rank for. */
export const commonKeywords = (ctx: PluginContext, s: Settings, competitor: string, limit = 15) =>
	intersection(ctx, s, competitor, true, limit);

interface HistoryItem {
	year: number;
	month: number;
	metrics?: { organic?: Record<string, number | null> | null } | null;
}

/** Monthly organic metrics for a domain, oldest first, about the last 12 months. */
export async function rankHistory(ctx: PluginContext, s: Settings, domain: string): Promise<MonthMetrics[]> {
	const from = new Date();
	from.setUTCMonth(from.getUTCMonth() - 12, 1);
	const result = await call<{ items?: HistoryItem[] | null }>(
		ctx,
		s,
		"/dataforseo_labs/google/historical_rank_overview/live",
		{ target: domain, ...locale(s), date_from: from.toISOString().slice(0, 10) },
	);
	return (result?.items ?? [])
		.map((item) => {
			const m = item.metrics?.organic ?? {};
			const sum = (...keys: string[]) => keys.reduce((total, key) => total + (m[key] ?? 0), 0);
			return {
				month: `${item.year}-${String(item.month).padStart(2, "0")}`,
				traffic: Math.round(m.etv ?? 0),
				keywords: m.count ?? 0,
				value: Math.round(m.estimated_paid_traffic_cost ?? 0),
				positions: {
					top3: sum("pos_1", "pos_2_3"),
					top10: sum("pos_4_10"),
					top20: sum("pos_11_20"),
					top50: sum("pos_21_30", "pos_31_40", "pos_41_50"),
					top100: sum("pos_51_60", "pos_61_70", "pos_71_80", "pos_81_90", "pos_91_100"),
				},
			};
		})
		.sort((a, b) => a.month.localeCompare(b.month));
}

/** Keywords that mention the seed or are searched alongside it. */
export async function relatedKeywords(ctx: PluginContext, s: Settings, seed: string): Promise<Keyword[]> {
	const result = await call<{ items?: { keyword_data: KeywordData }[] | null }>(
		ctx,
		s,
		"/dataforseo_labs/google/related_keywords/live",
		{ keyword: seed.toLowerCase(), ...locale(s), depth: 2, limit: 25 },
	);
	return (result?.items ?? []).map((item) => toKeyword(item.keyword_data));
}

/** Domains that rank for the same keywords as ours. */
export async function competitorDomains(ctx: PluginContext, s: Settings) {
	if (!s.targetDomain) throw new ServiceError(SERVICE, "set the site URL in the CMS settings");
	const result = await call<{ items?: { domain: string; intersections?: number }[] | null }>(
		ctx,
		s,
		"/dataforseo_labs/google/competitors_domain/live",
		{ target: s.targetDomain, ...locale(s), limit: 10, exclude_top_domains: true },
	);
	return (result?.items ?? [])
		.filter((item) => item.domain !== s.targetDomain)
		.map((item) => ({ domain: item.domain, shared: item.intersections ?? 0 }));
}

interface SerpItem {
	type: string;
	rank_group?: number;
	url?: string;
	domain?: string;
	title?: string;
	items?: { title?: string }[] | null;
}

/** Every domain cited anywhere inside an AI Overview item. */
function citedDomains(value: unknown, found = new Set<string>()): Set<string> {
	if (Array.isArray(value)) for (const item of value) citedDomains(item, found);
	else if (value && typeof value === "object") {
		for (const [key, child] of Object.entries(value)) {
			if (key === "references" && Array.isArray(child)) {
				for (const ref of child as { domain?: string }[]) {
					if (ref?.domain) found.add(ref.domain.toLowerCase().replace(/^www\./, ""));
				}
			} else citedDomains(child, found);
		}
	}
	return found;
}

export function parseSerp(items: SerpItem[]): Serp {
	const overview = items.filter((item) => item.type === "ai_overview");
	return {
		organic: items
			.filter((item) => item.type === "organic" && item.url)
			.map((item) => ({
				rank: item.rank_group ?? 0,
				url: item.url!,
				domain: (item.domain ?? "").toLowerCase().replace(/^www\./, ""),
				title: cleanText(item.title),
			})),
		questions: items
			.filter((item) => item.type === "people_also_ask")
			.flatMap((item) => (item.items ?? []).map((q) => cleanText(q.title)))
			.filter(Boolean),
		...(overview.length ? { aiOverview: { domains: [...citedDomains(overview)] } } : {}),
	};
}

export async function serp(ctx: PluginContext, s: Settings, keyword: string, depth = 10): Promise<Serp> {
	const result = await call<{ items?: SerpItem[] | null }>(ctx, s, "/serp/google/organic/live/advanced", {
		keyword,
		...locale(s),
		depth,
		people_also_ask_click_depth: 1,
	});
	return parseSerp(result?.items ?? []);
}

/** Queue several SERP checks in one request. Results are keyed by tag. */
export async function postSerpTasks(ctx: PluginContext, s: Settings, tasks: { tag: string; keyword: string }[], depth: number) {
	const body = await send(
		ctx,
		s,
		"/serp/google/organic/task_post",
		tasks.map(({ tag, keyword }) => ({ keyword, tag, ...locale(s), depth, load_async_ai_overview: true })),
	);
	return new Map(
		(body.tasks ?? []).map((task) => [
			task.data?.tag ?? "",
			// 20100: task created.
			task.status_code === 20100 && task.id
				? { id: task.id, error: "" }
				: { id: "", error: `DataForSEO: ${task.status_code} ${task.status_message}` },
		]),
	);
}

/** Free lookup that proves a Treg token works. Treg does not share the DataForSEO balance. */
export async function tregCheck(ctx: PluginContext, s: Settings): Promise<void> {
	await send(ctx, s, "/dataforseo_labs/google/available_history");
}

/** Free account lookup, used by the setup check. Direct connection only. */
export async function accountBalance(ctx: PluginContext, s: Settings): Promise<number | null> {
	const [user] = await results<{ money?: { balance?: number } }>(ctx, s, "/appendix/user_data");
	return user?.money?.balance ?? null;
}

/** Direct connection only: Treg has no ready list, so its tasks are asked for one by one. */
export async function readySerpTasks(ctx: PluginContext, s: Settings): Promise<Set<string>> {
	const items = await results<{ id: string }>(ctx, s, "/serp/google/organic/tasks_ready");
	return new Set(items.map((item) => item.id));
}

/** Null while the task is still in the queue. */
export async function serpTask(ctx: PluginContext, s: Settings, id: string): Promise<Serp | null> {
	const task = (await send<{ items?: SerpItem[] | null }>(ctx, s, `/serp/google/organic/task_get/advanced/${encodeURIComponent(id)}`))
		.tasks?.[0];
	// 40601: handed to a worker. 40602: in the queue.
	if (task?.status_code === 40601 || task?.status_code === 40602) return null;
	if (task?.status_code !== 20000) {
		throw new ServiceError(SERVICE, `${task?.status_code ?? 0} ${task?.status_message ?? "task not found"}`);
	}
	return parseSerp(task.result?.[0]?.items ?? []);
}

interface MentionMetrics {
	key?: string;
	total?: { mentions?: number; ai_search_volume?: number } | null;
	platform?: { key?: string; mentions?: number }[] | null;
}

/** Mentions in AI answers (Google AI Overviews and ChatGPT) for several brands side by side. */
export async function llmMentions(
	ctx: PluginContext,
	s: Settings,
	targets: { name: string; entity: { domain: string } | { keyword: string } }[],
): Promise<AiVisibility["rows"]> {
	const result = await call<{ items?: MentionMetrics[] | null }>(
		ctx,
		s,
		"/ai_optimization/llm_mentions/multi_target_metrics/live",
		{ targets: targets.map((t) => ({ key: t.name, target: [t.entity] })), ...locale(s) },
	);
	return targets.map(({ name }) => {
		const item = result?.items?.find((i) => i.key === name);
		return {
			name,
			mentions: item?.total?.mentions ?? (item?.platform ?? []).reduce((sum, p) => sum + (p.mentions ?? 0), 0),
			searchVolume: item?.total?.ai_search_volume ?? 0,
			platforms: Object.fromEntries((item?.platform ?? []).map((p) => [p.key ?? "", p.mentions ?? 0])),
		};
	});
}

export async function startCrawl(ctx: PluginContext, s: Settings, maxPages: number): Promise<string> {
	if (!s.targetDomain) throw new ServiceError(SERVICE, "set the site URL in the CMS settings");
	const task = (
		await send(ctx, s, "/on_page/task_post", [{ target: s.targetDomain, max_crawl_pages: maxPages, load_resources: false }])
	).tasks?.[0];
	if (task?.status_code !== 20100 || !task.id) {
		throw new ServiceError(SERVICE, `${task?.status_code ?? 0} ${task?.status_message ?? "crawl was not created"}`);
	}
	return task.id;
}

export interface CrawlPage {
	url: string;
	broken_links?: boolean;
	duplicate_content?: boolean;
	status_code?: number;
	checks?: Record<string, boolean>;
}

export interface CrawlLink {
	link_from?: string;
	link_to?: string;
	page_to_status_code?: number;
}

/** Null while the crawl is still running. */
export async function crawlReport(ctx: PluginContext, s: Settings, id: string) {
	const summary = (await send<{ crawl_progress?: string; page_metrics?: { onpage_score?: number } }>(
		ctx,
		s,
		`/on_page/summary/${encodeURIComponent(id)}`,
	)).tasks?.[0];
	// A task that was only just created has no result yet.
	if (summary?.status_code === 40601 || summary?.status_code === 40602) return null;
	if (summary?.status_code !== 20000) {
		throw new ServiceError(SERVICE, `${summary?.status_code ?? 0} ${summary?.status_message ?? "crawl not found"}`);
	}
	const head = summary.result?.[0];
	if (head?.crawl_progress !== "finished") return null;
	// A section that cannot be read is skipped rather than losing the whole crawl.
	const section = async <T>(path: string, task: object): Promise<T[]> => {
		try {
			return (await call<{ items?: T[] | null }>(ctx, s, path, task))?.items ?? [];
		} catch (error) {
			if (error instanceof RateLimitError) throw error;
			ctx.log.warn("Crawl section failed", { path, error: errorMessage(error) });
			return [];
		}
	};
	const [pages, links, chains] = await Promise.all([
		section<CrawlPage>("/on_page/pages", { id, limit: 500 }),
		section<CrawlLink>("/on_page/links", { id, limit: 200, filters: [["is_broken", "=", true]] }),
		section<{ chain?: CrawlLink[] }>("/on_page/redirect_chains", { id, limit: 100 }),
	]);
	return { score: head.page_metrics?.onpage_score ?? null, pages, links, chains };
}

async function instantPage(ctx: PluginContext, s: Settings, url: string): Promise<PageOutline | null> {
	const result = await call<{
		items?: {
			meta?: {
				title?: string;
				htags?: Record<string, string[]> | null;
				content?: { plain_text_word_count?: number } | null;
			} | null;
		}[];
	}>(ctx, s, "/on_page/instant_pages", { url });
	const meta = result?.items?.[0]?.meta;
	if (!meta) return null;
	return {
		url,
		title: cleanText(meta.title),
		wordCount: meta.content?.plain_text_word_count ?? null,
		headings: ([1, 2, 3] as const).flatMap((level) =>
			(meta.htags?.[`h${level}`] ?? [])
				.map((text) => ({ level, text: cleanText(text) }))
				.filter((h) => h.text),
		),
	};
}

/** Headings and word counts for several pages. Pages that fail are skipped. */
export async function pageOutlines(ctx: PluginContext, s: Settings, urls: string[]): Promise<PageOutline[]> {
	const settled = await Promise.allSettled(urls.map((url) => instantPage(ctx, s, url)));
	const pages = settled.flatMap((r) => (r.status === "fulfilled" && r.value ? [r.value] : []));
	const failure = settled.find((r) => r.status === "rejected");
	if (!pages.length && failure?.status === "rejected") throw failure.reason;
	return pages;
}

/** Top competitor URLs, excluding our own domain. */
export function competitorUrls(result: Serp, s: Settings, count = 3): string[] {
	return result.organic
		.filter((item) => item.domain !== s.targetDomain)
		.slice(0, count)
		.map((item) => item.url);
}
