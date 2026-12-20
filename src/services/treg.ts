/**
 * SEO data requests through Treg. Keep the catalog route and endpoint paths as published.
 * Calls are billed; the cost of each response goes into the spend ledger.
 */
import type { PluginContext } from "emdash";
import { cleanText } from "../lib/blocks";
import { isReferenceSerp } from "../lib/serp-competitors";
import { errorMessage, RateLimitError, requestJson, ServiceError, setCooldown } from "../lib/http";
import type { AiVisibility, CitedFeature, Keyword, KeywordRecord, MonthMetrics, PageOutline, Serp, Settings, SharedKeyword } from "../types";
import { checkBudget, recordSpend } from "./budget";
import type { DraftImage } from "../lib/draft-image-types";
import type { TregImageResult } from "./treg-image-types";

const TREG_BASE = "https://treg.to/call/dataforseo";
const SERVICE = "Treg";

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

/** Whether a Treg token is configured. */
export const hasTregToken = (s: Settings): boolean => Boolean(s.tregToken);

/** POST with a body, GET without one. Returns the whole envelope after rate limit and account errors. */
async function send<T>(ctx: PluginContext, settings: Settings, path: string, tasks?: object[], free = false, timeoutMs?: number) {
	if (!hasTregToken(settings)) throw new ServiceError(SERVICE, "add the Treg token in Settings");
	// Reading results already paid for is always allowed.
	if (!free && tasks) await checkBudget(ctx, settings, "usd");
	const body = await requestJson<Envelope<T>>(ctx, SERVICE, `${TREG_BASE}${path}`, {
		method: tasks ? "POST" : "GET",
		headers: { "X-Treg-Token": settings.tregToken, "Content-Type": "application/json" },
		...(tasks ? { body: JSON.stringify(tasks) } : {}),
	}, { timeoutMs });
	// GET responses repeat the cost of the task that was already recorded when posted.
	if (tasks) await recordSpend(ctx, { usd: body.cost });
	const codes = [body.status_code, body.tasks?.[0]?.status_code];
	// 40202: rate limit per minute. 40209: too many simultaneous requests.
	if (codes.includes(40202) || codes.includes(40209)) return setCooldown(ctx, SERVICE, 60);
	if (body.status_code !== 20000) throw new ServiceError(SERVICE, `${body.status_code} ${body.status_message}`);
	return body;
}

async function results<T>(ctx: PluginContext, settings: Settings, path: string, task?: object, timeoutMs?: number): Promise<T[]> {
	const result = (await send<T>(ctx, settings, path, task ? [task] : undefined, false, timeoutMs)).tasks?.[0];
	if (result?.status_code !== 20000) {
		throw new ServiceError(SERVICE, `${result?.status_code ?? 0} ${result?.status_message ?? "no task in the response"}`);
	}
	return result.result ?? [];
}

const call = async <T>(ctx: PluginContext, settings: Settings, path: string, task?: object, timeoutMs?: number): Promise<T | null> =>
	(await results<T>(ctx, settings, path, task, timeoutMs))[0] ?? null;

const locale = (s: Settings) => ({ location_code: s.locationCode, language_code: s.languageCode });

export async function searchTregImages(ctx: PluginContext, settings: Settings, query: string): Promise<DraftImage[]> {
	const result = await call<{ items?: TregImageResult[] | null }>(ctx, settings, "/serp/google/images/live/advanced", {
		keyword: query.replaceAll("%", "%25").replaceAll("+", "%2B"),
		...locale(settings),
		device: "desktop",
		depth: 20,
	});
	return (result?.items ?? []).flatMap((item) => {
		if (item.type !== "images_search" || !item.source_url?.startsWith("https://") || !item.url?.startsWith("https://")) return [];
		return [{ src: item.source_url, sourceUrl: item.url, title: cleanText(item.alt || item.title).slice(0, 150) }];
	}).slice(0, 3);
}

interface KeywordData {
	keyword: string;
	keyword_info?: {
		search_volume?: number | null;
		cpc?: number | null;
		monthly_searches?: { year: number; month: number; search_volume?: number | null }[] | null;
	};
	keyword_properties?: { keyword_difficulty?: number | null };
	search_intent_info?: { main_intent?: string | null };
	serp_info?: { serp_item_types?: string[] | null } | null;
}

const toKeyword = (item: KeywordData): Keyword => {
	const months = (item.keyword_info?.monthly_searches ?? [])
		.map((m) => ({ month: `${m.year}-${String(m.month).padStart(2, "0")}`, volume: m.search_volume ?? 0 }))
		.sort((a, b) => a.month.localeCompare(b.month))
		.slice(-12);
	const types = item.serp_info?.serp_item_types;
	return {
		keyword: item.keyword,
		volume: item.keyword_info?.search_volume ?? null,
		difficulty: item.keyword_properties?.keyword_difficulty ?? null,
		intent: item.search_intent_info?.main_intent ?? null,
		cpc: item.keyword_info?.cpc ?? null,
		...(months.length ? { trend: months } : {}),
		...(types ? { aiOverview: types.includes("ai_overview") } : {}),
	};
};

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

type RankElement = { rank_group?: number | null } | null;
type Intersection = {
	total_count?: number;
	items?: { keyword_data: KeywordData; first_domain_serp_element?: RankElement; second_domain_serp_element?: RankElement }[] | null;
};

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
	const keywords: SharedKeyword[] = (result?.items ?? []).map((item) => ({
		...toKeyword(item.keyword_data),
		// The competitor is the first target, our site the second.
		...(shared ? { theirs: item.first_domain_serp_element?.rank_group ?? null, ours: item.second_domain_serp_element?.rank_group ?? null } : {}),
	}));
	return { total: result?.total_count ?? 0, keywords };
}

export const contentGap = (ctx: PluginContext, s: Settings, competitor: string, limit = 25) =>
	intersection(ctx, s, competitor, false, limit);

/** Keywords both domains rank for. */
export const commonKeywords = (ctx: PluginContext, s: Settings, competitor: string, limit = 15) =>
	intersection(ctx, s, competitor, true, limit);

type MetricsData = KeywordData;

interface RankedItem {
	keyword_data: MetricsData;
	ranked_serp_element?: {
		serp_item_types?: string[] | null;
		serp_item?: { type?: string; rank_group?: number | null; url?: string | null; etv?: number | null } | null;
	} | null;
}

/** One record per keyword: the API lists our organic result, snippet and AI Overview citation separately. */
export function rankedRecords(items: RankedItem[], at: string): KeywordRecord[] {
	const records = new Map<string, KeywordRecord>();
	for (const item of items) {
		const data = item.keyword_data;
		const element = item.ranked_serp_element?.serp_item;
		const id = data.keyword.toLowerCase();
		const record = records.get(id) ?? {
			...toKeyword(data),
			cpc: data.keyword_info?.cpc ?? null,
			position: null,
			previousPosition: null,
			url: "",
			traffic: null,
			features: data.serp_info?.serp_item_types ?? item.ranked_serp_element?.serp_item_types ?? [],
			citedIn: [] as CitedFeature[],
			updatedAt: at,
		};
		records.set(id, record);
		if (!element) continue;
		if (element.type === "ai_overview_reference") record.citedIn.push("ai_overview");
		else {
			if (element.type === "featured_snippet") record.citedIn.push("featured_snippet");
			// The organic result gives the position; a snippet only when there is no other.
			if (element.type === "organic" || record.position === null) {
				record.position = element.rank_group ?? record.position;
				record.url = element.url ?? record.url;
			}
		}
		record.url ||= element.url ?? "";
		if (typeof element.etv === "number") record.traffic = (record.traffic ?? 0) + element.etv;
	}
	return [...records.values()].map((r) => ({ ...r, citedIn: [...new Set(r.citedIn)] }));
}

/** Every keyword the domain ranks for, most searched first. Billed per row. */
export async function rankedKeywords(ctx: PluginContext, s: Settings, limit: number, at: string, keywords?: readonly string[]): Promise<KeywordRecord[]> {
	if (!s.targetDomain) throw new ServiceError(SERVICE, "set the site URL in the CMS settings");
	const result = await call<{ items?: RankedItem[] | null }>(ctx, s, "/dataforseo_labs/google/ranked_keywords/live", {
		target: s.targetDomain,
		...locale(s),
		item_types: ["organic", "featured_snippet", "ai_overview_reference"],
		limit,
		...(keywords ? { filters: ["keyword_data.keyword", "in", keywords] } : {}),
		order_by: ["keyword_data.keyword_info.search_volume,desc"],
	});
	return rankedRecords(result?.items ?? [], at);
}

/** Metrics for keywords we already know, such as Search Console queries. At most 700. */
export async function keywordOverview(ctx: PluginContext, s: Settings, keywords: string[], at: string): Promise<KeywordRecord[]> {
	const usable = keywords.filter((k) => k.length <= 80 && k.split(/\s+/).length <= 10).slice(0, 700);
	if (!usable.length) return [];
	const result = await call<{ items?: MetricsData[] | null }>(ctx, s, "/dataforseo_labs/google/keyword_overview/live", {
		keywords: usable,
		...locale(s),
		include_serp_info: true,
	});
	return (result?.items ?? []).map((data) => ({
		...toKeyword(data),
		cpc: data.keyword_info?.cpc ?? null,
		position: null,
		previousPosition: null,
		url: "",
		traffic: null,
		features: data.serp_info?.serp_item_types ?? [],
		citedIn: [],
		updatedAt: at,
	}));
}

/** Easier keywords in the same categories as the seeds, most searched first. */
export async function keywordIdeas(
	ctx: PluginContext,
	s: Settings,
	seeds: string[],
	{ maxDifficulty, minVolume, limit }: { maxDifficulty: number; minVolume: number; limit: number },
): Promise<Keyword[]> {
	const result = await call<{ items?: KeywordData[] | null }>(ctx, s, "/dataforseo_labs/google/keyword_ideas/live", {
		keywords: seeds.slice(0, 200),
		...locale(s),
		limit,
		filters: [
			["keyword_properties.keyword_difficulty", "<", maxDifficulty],
			"and",
			["keyword_info.search_volume", ">=", minVolume],
		],
		order_by: ["keyword_info.search_volume,desc"],
	});
	return (result?.items ?? []).map(toKeyword);
}

/** Domains an AI answer from ChatGPT cites, with web search on. Billed per question. */
export async function chatGptCitations(ctx: PluginContext, s: Settings, prompt: string) {
	const result = await call<{
		items?: { sections?: { text?: string; annotations?: { url?: string }[] | null }[] | null }[] | null;
	}>(
		ctx,
		s,
		"/ai_optimization/chat_gpt/llm_responses/live",
		{ user_prompt: prompt.slice(0, 500), model_name: "gpt-4.1-mini", web_search: true, force_web_search: true, max_output_tokens: 600 },
		25_000,
	);
	const sections = (result?.items ?? []).flatMap((item) => item.sections ?? []);
	const domains = sections.flatMap((section) =>
		(section.annotations ?? []).flatMap((a) => {
			try {
				return a.url ? [new URL(a.url).hostname.toLowerCase().replace(/^www\./, "")] : [];
			} catch {
				return [];
			}
		}),
	);
	return { answered: sections.some((section) => section.text), domains: [...new Set(domains)] };
}

/** The AI Overview Google shows for a question, if any, and the domains it cites. */
export async function aiOverviewCitations(ctx: PluginContext, s: Settings, prompt: string) {
	const result = await call<{ items?: SerpItem[] | null }>(
		ctx,
		s,
		"/serp/google/organic/live/advanced",
		{ keyword: prompt.slice(0, 700), ...locale(s), depth: 10, load_async_ai_overview: true },
		25_000,
	);
	const overview = parseSerp(result?.items ?? []).aiOverview;
	return { answered: Boolean(overview), domains: overview?.domains ?? [] };
}

/** Ranks on a 0 to 100 scale instead of the default 0 to 1000. */
const RANK_SCALE = { rank_scale: "one_hundred" };

const backlinkCall = <T>(ctx: PluginContext, s: Settings, section: string, task: object) =>
	call<T>(ctx, s, `/backlinks/${section}/live`, task);

export async function domainRanks(ctx: PluginContext, s: Settings, targets: string[]) {
	const result = await backlinkCall<{ items?: { target: string; rank?: number | null }[] | null }>(ctx, s, "bulk_ranks", { targets, ...RANK_SCALE });
	return Object.fromEntries((result?.items ?? []).flatMap(({ target, rank }) => typeof rank === "number" ? [[target, rank]] : []));
}

export const backlinkSummary = (ctx: PluginContext, s: Settings) =>
	backlinkCall<{ rank?: number; backlinks?: number; referring_domains?: number; broken_backlinks?: number }>(ctx, s, "summary", {
		target: s.targetDomain,
		include_subdomains: true,
		...RANK_SCALE,
	});

export async function referringDomains(ctx: PluginContext, s: Settings, limit = 100) {
	const result = await backlinkCall<{ items?: { domain?: string; rank?: number; backlinks?: number; first_seen?: string }[] | null }>(
		ctx,
		s,
		"referring_domains",
		{ target: s.targetDomain, limit, order_by: ["rank,desc"], ...RANK_SCALE },
	);
	return (result?.items ?? []).map((i) => ({
		domain: i.domain ?? "",
		rank: i.rank ?? 0,
		backlinks: i.backlinks ?? 0,
		firstSeen: i.first_seen ?? "",
	}));
}

interface BacklinkItem {
	url_from?: string;
	url_to?: string;
	domain_from?: string;
	anchor?: string | null;
	first_seen?: string;
	url_to_status_code?: number | null;
	page_from_title?: string | null;
	domain_from_rank?: number | null;
	text_pre?: string | null;
	text_post?: string | null;
}

const BACKLINK_LISTS = {
	top: { limit: 500, order_by: ["domain_from_rank,desc"] },
	recent: { limit: 100, order_by: ["first_seen,desc"] },
	broken: { limit: 100, filters: [["is_broken", "=", true]] },
};

/** Links from the strongest sites, the newest links, or those pointing at a failing page. */
export async function backlinkList(ctx: PluginContext, s: Settings, list: keyof typeof BACKLINK_LISTS) {
	const result = await backlinkCall<{ items?: BacklinkItem[] | null }>(ctx, s, "backlinks", {
		target: s.targetDomain,
		...RANK_SCALE,
		mode: "as_is",
		...BACKLINK_LISTS[list],
	});
	return (result?.items ?? []).map((i) => ({
		from: i.url_from ?? "",
		to: i.url_to ?? "",
		domain: i.domain_from ?? "",
		anchor: cleanText(i.anchor),
		firstSeen: i.first_seen ?? "",
		status: i.url_to_status_code ?? 0,
		title: cleanText(i.page_from_title).slice(0, 200),
		rank: i.domain_from_rank ?? null,
		/** The words around the anchor. */
		before: cleanText(i.text_pre).slice(-80),
		after: cleanText(i.text_post).slice(0, 80),
	}));
}

export async function backlinkAnchors(ctx: PluginContext, s: Settings, limit = 50) {
	const result = await backlinkCall<{ items?: { anchor?: string | null; backlinks?: number; referring_domains?: number }[] | null }>(
		ctx,
		s,
		"anchors",
		{ target: s.targetDomain, limit, order_by: ["backlinks,desc"] },
	);
	return (result?.items ?? []).map((i) => ({ anchor: cleanText(i.anchor), backlinks: i.backlinks ?? 0, domains: i.referring_domains ?? 0 }));
}

export async function backlinkHistory(ctx: PluginContext, s: Settings) {
	const from = new Date();
	from.setUTCMonth(from.getUTCMonth() - 11, 1);
	const history = (dateFrom?: string) => backlinkCall<{
		items?: {
			date?: string;
			new_backlinks?: number;
			lost_backlinks?: number;
			new_referring_domains?: number;
			lost_referring_domains?: number;
		}[] | null;
	}>(ctx, s, "timeseries_new_lost_summary", {
		target: s.targetDomain,
		group_range: "month",
		...(dateFrom ? { date_from: dateFrom } : {}),
	});
	const result = await history(from.toISOString().slice(0, 10)).catch((error: unknown) => {
		if (!(error instanceof ServiceError) || !/\binvalid\b/i.test(error.message) || !/\bdate_from\b/i.test(error.message)) throw error;
		return history();
	});
	return (result?.items ?? []).map((i) => ({
		month: (i.date ?? "").slice(0, 7),
		newDomains: i.new_referring_domains ?? 0,
		lostDomains: i.lost_referring_domains ?? 0,
		newLinks: i.new_backlinks ?? 0,
		lostLinks: i.lost_backlinks ?? 0,
	}));
}

/** Domains that link to at least two of the competitors and not to us. */
export async function linkIntersect(ctx: PluginContext, s: Settings, competitors: string[], limit = 200) {
	const targets = Object.fromEntries(competitors.map((domain, i) => [String(i + 1), domain]));
	const result = await backlinkCall<{
		items?: { domain_intersection?: Record<string, { target?: string; rank?: number } | null> | null }[] | null;
	}>(ctx, s, "domain_intersection", { targets, exclude_targets: [s.targetDomain], intersection_mode: "partial", limit, ...RANK_SCALE });
	return (result?.items ?? [])
		.flatMap((item) => {
			const found = Object.entries(item.domain_intersection ?? {}).filter(([, value]) => value?.target);
			if (found.length < 2) return [];
			return [
				{
					domain: found[0]![1]!.target!,
					rank: Math.max(...found.map(([, value]) => value!.rank ?? 0)),
					competitors: found.map(([key]) => targets[key] ?? key),
				},
			];
		})
		.sort((a, b) => b.competitors.length - a.competitors.length || b.rank - a.rank);
}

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
	const result = await call<{ items?: { domain: string; intersections?: number; full_domain_metrics?: { organic?: { etv?: number | null } | null } | null }[] | null }>(
		ctx,
		s,
		"/dataforseo_labs/google/competitors_domain/live",
		{ target: s.targetDomain, ...locale(s), limit: 10, exclude_top_domains: true },
	);
	return (result?.items ?? [])
		.filter((item) => item.domain !== s.targetDomain)
		.map((item) => ({
			domain: item.domain,
			shared: item.intersections ?? 0,
			traffic: item.full_domain_metrics?.organic?.etv ?? null,
		}));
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
				: { id: "", error: `Treg: ${task.status_code} ${task.status_message}` },
		]),
	);
}

/** Free lookup that checks the Treg token. */
export async function tregCheck(ctx: PluginContext, s: Settings): Promise<void> {
	await send(ctx, s, "/dataforseo_labs/google/available_history");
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
	meta?: { htags?: Record<string, string[]>; images_size?: number; inbound_links_count?: number };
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
	let partial = false;
	const section = async <T>(path: string, task: object): Promise<T[]> => {
		try {
			return (await call<{ items?: T[] | null }>(ctx, s, path, task))?.items ?? [];
		} catch (error) {
			if (error instanceof RateLimitError) throw error;
			partial = true;
			ctx.log.warn("Crawl section failed", { path, error: errorMessage(error) });
			return [];
		}
	};
	const [pages, links, chains] = await Promise.all([
		section<CrawlPage>("/on_page/pages", { id, limit: 500 }),
		section<CrawlLink>("/on_page/links", { id, limit: 200, filters: [["is_broken", "=", true]] }),
		section<{ chain?: CrawlLink[] }>("/on_page/redirect_chains", { id, limit: 100 }),
	]);
	return { score: head.page_metrics?.onpage_score ?? null, pages, links, chains, partial };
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

/** Top competitor URLs, excluding our own domain and reference or platform pages. */
export function competitorUrls(result: Serp, s: Settings, count = 3): string[] {
	const others = result.organic.filter((item) => item.domain !== s.targetDomain);
	const rivals = others.filter((item) => !isReferenceSerp(item.domain, item.url));
	return (rivals.length ? rivals : others).slice(0, count).map((item) => item.url);
}

interface ContentItem {
	url?: string;
	domain?: string;
	main_domain?: string;
	url_rank?: number | null;
	page_types?: string[] | null;
	fetch_time?: string | null;
	content_info?: {
		title?: string | null;
		main_title?: string | null;
		author?: string | null;
		snippet?: string | null;
		date_published?: string | null;
		connotation_types?: { positive?: number | null; negative?: number | null; neutral?: number | null } | null;
	} | null;
}

/** A page that cites a brand term, as Treg Content Analysis reports it. */
export interface ContentCitation {
	url: string;
	domain: string;
	title: string;
	author: string;
	snippet: string;
	publishedAt: string;
	fetchedAt: string;
	rank: number;
	pageTypes: string[];
	sentiments: { positive: number; negative: number; neutral: number };
}

/** The newest pages that cite `term`, with the model's reading of their sentiment. Billed per row. */
export async function contentCitations(ctx: PluginContext, s: Settings, term: string, limit: number): Promise<ContentCitation[]> {
	const result = await call<{ items?: ContentItem[] | null }>(ctx, s, "/content_analysis/search/live", {
		keyword: term,
		search_mode: "as_is",
		limit,
		order_by: ["content_info.date_published,desc"],
	});
	return (result?.items ?? []).flatMap((item) => {
		const info = item.content_info;
		if (!item.url || !info) return [];
		return [
			{
				url: item.url,
				domain: item.main_domain ?? item.domain ?? new URL(item.url).hostname,
				title: info.title ?? info.main_title ?? "",
				author: info.author ?? "",
				snippet: info.snippet ?? "",
				publishedAt: info.date_published ?? "",
				fetchedAt: item.fetch_time ?? "",
				rank: item.url_rank ?? 0,
				pageTypes: item.page_types ?? [],
				sentiments: {
					positive: info.connotation_types?.positive ?? 0,
					negative: info.connotation_types?.negative ?? 0,
					neutral: info.connotation_types?.neutral ?? 0,
				},
			},
		];
	});
}
