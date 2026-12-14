/**
 * The keyword cache: what Treg says we rank for, metrics for our Search Console queries,
 * easy keyword ideas and past positions. Billed, so refreshed monthly and on demand.
 */
import type { PluginContext } from "emdash";
import { errorMessage } from "../lib/http";
import { mergeKeywords, type KeywordRow } from "../lib/keywords";
import { terms } from "../lib/links";
import { loadSettings } from "../lib/settings";
import { hashId, now, queryAll, replaceRows, store } from "../lib/store";
import type { Idea, Ideas, KeywordRecord, QuerySnapshot, Settings, SiteProfile } from "../types";
import { hasTregToken, keywordIdeas, keywordOverview, rankedKeywords } from "./treg";
import { tregHistoryRows, saveHistory } from "./history";
import { listCompetitors, refreshOverview, OVERVIEW_KEY } from "./insights";
import { getProfile, rateUnscored } from "./profile";

const REFRESHED_KEY = "keywords:refreshed";
export const IDEAS_KEY = "keywords:ideas";
const MONTH = 30 * 86_400_000;
/** Most rows read back: the ranked limit plus metrics for Search Console queries. */
const MAX_RECORDS = 1_700;
/** Ideas worth calling easy. */
export const EASY = { maxDifficulty: 30, minVolume: 50 };
const MAX_IDEAS = 200;

export interface Refreshed {
	at: string;
	domain: string;
}

export const keywordId = (keyword: string) => hashId(keyword.toLowerCase());

export const lastRefresh = (ctx: PluginContext) => ctx.kv.get<Refreshed>(REFRESHED_KEY);

/** Cached records of the current domain. */
export async function listRecords(ctx: PluginContext, s: Settings): Promise<KeywordRecord[]> {
	const refreshed = await lastRefresh(ctx);
	if (refreshed?.domain !== s.targetDomain) return [];
	return (await queryAll(store(ctx).keywords, {}, MAX_RECORDS)).map((r) => r.data);
}

export async function loadKeywords(ctx: PluginContext, s: Settings, queries: QuerySnapshot[]): Promise<KeywordRow[]> {
	return mergeKeywords(queries, await listRecords(ctx, s), s.brandTerms);
}

/** Ideas that fit our topics and that nothing of ours ranks for. */
export function pickIdeas(found: { keyword: string; volume: number | null; difficulty: number | null; intent: string | null }[], profile: SiteProfile, ranked: Set<string>): Idea[] {
	const pillars = profile.pillars.map((name) => ({ name, words: new Set(terms(name)) }));
	const seeds = new Set(profile.seedKeywords.flatMap(terms));
	return found
		.flatMap((keyword) => {
			if (ranked.has(keyword.keyword.toLowerCase())) return [];
			const words = terms(keyword.keyword);
			const home = pillars.find((p) => words.some((w) => p.words.has(w)));
			// Category matches can be far off topic, so a shared word with a pillar or seed is required.
			if (!home && !words.some((w) => seeds.has(w))) return [];
			return [{ ...keyword, pillar: home?.name ?? "" }];
		})
		.slice(0, MAX_IDEAS);
}

/**
 * AI relevance scores for keywords that could become suggestions. Ideas and competitor keywords go
 * first: they stay hidden until scored.
 */
export async function scoreKeywords(ctx: PluginContext): Promise<string> {
	const s = await loadSettings(ctx);
	if (!s.llmApiKey || !(await getProfile(ctx))) throw new Error("Add an AI key in Settings and analyze your site first");
	const [ideas, competitors, queries, records] = await Promise.all([
		ctx.kv.get<Ideas>(IDEAS_KEY),
		listCompetitors(ctx),
		queryAll(store(ctx).queries),
		listRecords(ctx, s),
	]);
	const { scored, left } = await rateUnscored(ctx, [
		...(ideas?.items ?? []).map((i) => i.keyword),
		...competitors.flatMap((c) => c.gap.map((k) => k.keyword)),
		...queries.map((r) => r.data).sort((a, b) => b.impressions - a.impressions).map((q) => q.query),
		...records.filter((r) => r.position).map((r) => r.keyword),
	]);
	return `Scored ${scored} keyword(s)${left ? `, ${left} still to score` : ""}`;
}

export async function refreshKeywords(ctx: PluginContext): Promise<string> {
	const s = await loadSettings(ctx);
	if (!hasTregToken(s)) throw new Error("Add a Treg token in Settings");
	if (!s.targetDomain) throw new Error("Set the site URL in the CMS settings");
	const db = store(ctx);
	const at = now();
	const [ranked, old, queries, profile] = await Promise.all([
		rankedKeywords(ctx, s, s.keywordLimit, at),
		queryAll(db.keywords, {}, MAX_RECORDS),
		queryAll(db.queries),
		getProfile(ctx),
	]);
	const before = new Map(old.map((r) => [r.id, r.data]));
	const known = new Set(ranked.map((r) => r.keyword.toLowerCase()));
	const unranked = queries.map((r) => r.data.query.toLowerCase()).filter((q) => !known.has(q));
	const seeds = profile ? [...profile.seedKeywords, ...profile.pillars.map((p) => p.toLowerCase())] : [];
	// A failing extra never loses the ranked keywords already paid for.
	const [metrics, ideas, history] = await Promise.allSettled([
		keywordOverview(ctx, s, unranked, at),
		seeds.length ? keywordIdeas(ctx, s, seeds, { ...EASY, limit: 500 }) : Promise.resolve(null),
		refreshOverview(ctx),
	]);
	const extra = metrics.status === "fulfilled" ? metrics.value : unranked.flatMap((q) => before.get(keywordId(q)) ?? []);
	const rows = [...ranked, ...extra].map((record) => {
		const id = keywordId(record.keyword);
		return { id, data: { ...record, previousPosition: before.get(id)?.position ?? null } };
	});
	await replaceRows(db.keywords, old.map((r) => r.id), [...new Map(rows.map((r) => [r.id, r])).values()]);
	await ctx.kv.set(REFRESHED_KEY, { at, domain: s.targetDomain } satisfies Refreshed);
	if (ideas.status === "fulfilled" && ideas.value && profile) {
		const ranking = new Set([...known, ...unranked]);
		await ctx.kv.set(IDEAS_KEY, { updatedAt: at, items: pickIdeas(ideas.value, profile, ranking) } satisfies Ideas);
	}
	if (history.status === "fulfilled") {
		const overview = await ctx.kv.get<{ history: Parameters<typeof tregHistoryRows>[0] }>(OVERVIEW_KEY);
		await saveHistory(ctx, "dfs", s.targetDomain, tregHistoryRows(overview?.history ?? []));
	}
	const [scoring] = await Promise.allSettled([s.llmApiKey && profile ? scoreKeywords(ctx) : Promise.resolve("")]);
	const failed = [metrics, ideas, history, scoring].flatMap((r) => (r.status === "rejected" ? [errorMessage(r.reason)] : []));
	const note = !profile ? " Analyze your site to get keyword ideas." : "";
	return `Found ${ranked.length} ranked keyword(s).${failed.length ? ` Some parts failed: ${failed[0]}` : ""}${note}`;
}

/** The monthly run. Only after a first refresh by a person, so nothing is billed unasked. */
export async function keywordStep(ctx: PluginContext): Promise<string> {
	const last = await lastRefresh(ctx);
	if (!last) return "Refresh keywords once on the Keywords page to start monthly updates";
	if (Date.now() - Date.parse(last.at) < MONTH) return "No keyword refresh due";
	return refreshKeywords(ctx);
}
