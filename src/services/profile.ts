/** The site profile: what the site is about, learned from its own content and search data. No crawl. */
import type { PluginContext } from "emdash";
import { bodyToText, cleanText } from "../lib/blocks";
import { BODY_FIELDS, entryTitle, listPublished, SUMMARY_FIELDS, type PublishedEntry } from "../lib/content";
import { loadSettings, normalizeDomain } from "../lib/settings";
import { now, store } from "../lib/store";
import type { PageSnapshot, QuerySnapshot, SiteProfile } from "../types";
import { UNTRUSTED_NOTE } from "./ai-writer";
import { array, complete, integer, object, string } from "./llm";

export const PROFILE_KEY = "profile";
/** Analyzing again is suggested after this many newly published posts. */
export const RELEARN_AFTER = 10;

const MAX_ENTRIES = 60;
const MAX_CONTENT = 30_000;
const LIMITS = { products: 12, pillars: 8, brandTerms: 8, seedKeywords: 20, competitors: 8 } as const;
type ListField = keyof typeof LIMITS;

export const getProfile = (ctx: PluginContext) => ctx.kv.get<SiteProfile>(PROFILE_KEY);

/** The model's 0 to 100 judgements: competitor domains by closeness, keywords by relevance. */
const COMPETITOR_SCORES = "competitors:scores";
const KEYWORD_SCORES = "keywords:scores";
export const KEYWORDS_PER_RATING = 100;
const MAX_RATINGS = 5;

type Scores = Record<string, number>;
const readMap = async (ctx: PluginContext, key: string) => (await ctx.kv.get<Scores>(key)) ?? {};
export const readScores = (ctx: PluginContext) => readMap(ctx, COMPETITOR_SCORES);
export const readKeywordScores = (ctx: PluginContext) => readMap(ctx, KEYWORD_SCORES);

type Rated = { domain: string; score: number };
const ratedSchema = array(object({ domain: string, score: integer }));
const SCORE_RULE = "score: 0 to 100, how likely it competes with this site. 100 is a direct competitor with the same product and audience, 50 overlaps in part, 0 is not a competitor.";

async function saveScores(ctx: PluginContext, key: string, rated: [string, number][]): Promise<void> {
	const scores = await readMap(ctx, key);
	for (const [name, score] of rated) {
		if (name && Number.isFinite(score)) scores[name] = Math.min(100, Math.max(0, Math.round(score)));
	}
	await ctx.kv.set(key, scores);
}

const saveCompetitorScores = (ctx: PluginContext, rated: Rated[]) =>
	saveScores(ctx, COMPETITOR_SCORES, rated.map((c) => [normalizeDomain(c.domain ?? ""), c.score]));

const normalizeKeywords = (list: string[]) => [...new Set(list.map((k) => cleanText(k).toLowerCase()).filter(Boolean))];

/** One AI request for up to `KEYWORDS_PER_RATING` normalized keywords. */
async function askScores(ctx: PluginContext, list: string[]): Promise<[string, number][]> {
	const wanted = new Set(list);
	const [s, profile] = await Promise.all([loadSettings(ctx), getProfile(ctx)]);
	const result = await complete<{ keywords: { keyword: string; score: number }[] }>(ctx, s, {
		system: `You are an SEO strategist. ${UNTRUSTED_NOTE}`,
		maxTokens: 5000,
		schema: object({ keywords: array(object({ keyword: string, score: integer })) }),
		user: `Rate every search phrase below for ${s.targetDomain || "our website"}. Repeat each phrase exactly.
score: 0 to 100, how relevant it is to what this site offers. 100 is searched by someone who wants our product, 50 is a related topic, 0 is unrelated.
Score 0 for news, sports and entertainment searches, and for searches that only look for another company's website or login, misspelled ones included.
${profileText(profile)}
<data>
${[...wanted].join("\n")}
</data>`,
	});
	return result.keywords
		.map((k): [string, number] => [cleanText(k.keyword ?? "").toLowerCase(), k.score])
		.filter(([keyword]) => wanted.has(keyword));
}

/** Score how relevant each keyword is to the site. One AI request; returns how many were scored. */
export async function rateKeywords(ctx: PluginContext, list: string[]): Promise<number> {
	const wanted = normalizeKeywords(list).slice(0, KEYWORDS_PER_RATING);
	if (!wanted.length) return 0;
	const rated = await askScores(ctx, wanted);
	await saveScores(ctx, KEYWORD_SCORES, rated);
	return rated.length;
}

/**
 * Score the keywords that have no score yet, first ones first, with up to `MAX_RATINGS` AI requests
 * side by side. Returns how many were scored and how many are left.
 */
export async function rateUnscored(ctx: PluginContext, list: string[]): Promise<{ scored: number; left: number }> {
	const scores = await readKeywordScores(ctx);
	const missing = normalizeKeywords(list).filter((k) => scores[k] === undefined);
	const batches = Array.from({ length: Math.min(MAX_RATINGS, Math.ceil(missing.length / KEYWORDS_PER_RATING)) }, (_, i) =>
		missing.slice(i * KEYWORDS_PER_RATING, (i + 1) * KEYWORDS_PER_RATING),
	);
	const settled = await Promise.allSettled(batches.map((batch) => askScores(ctx, batch)));
	const rated = settled.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
	// Saved once: parallel writes would overwrite each other.
	if (rated.length) await saveScores(ctx, KEYWORD_SCORES, rated);
	const failed = settled.find((r) => r.status === "rejected");
	if (failed?.status === "rejected" && !rated.length) throw failed.reason;
	return { scored: rated.length, left: missing.length - rated.length };
}

/** Score domains against the site profile. One AI request. */
export async function rateCompetitors(ctx: PluginContext, list: string[]): Promise<void> {
	const wanted = new Set(list);
	if (!wanted.size) return;
	const [s, profile] = await Promise.all([loadSettings(ctx), getProfile(ctx)]);
	const result = await complete<{ competitors: Rated[] }>(ctx, s, {
		system: `You are an SEO strategist. ${UNTRUSTED_NOTE}`,
		maxTokens: 2000,
		schema: object({ competitors: ratedSchema }),
		user: `Rate every domain below as a competitor of ${s.targetDomain || "our website"}.
${SCORE_RULE}
${profileText(profile)}
<data>
${[...wanted].join("\n")}
</data>`,
	});
	await saveCompetitorScores(ctx, result.competitors.filter((c) => wanted.has(normalizeDomain(c.domain ?? ""))));
}

const cleanList = (values: string[], limit: number) => {
	const seen = new Map<string, string>();
	for (const value of values) {
		const text = cleanText(value).slice(0, 120);
		if (text && !seen.has(text.toLowerCase())) seen.set(text.toLowerCase(), text);
	}
	return [...seen.values()].slice(0, limit);
};

const domains = (values: string[], own: string) =>
	cleanList(values.map(normalizeDomain), LIMITS.competitors).filter((d) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d) && d !== own);

/** Title, summary, headings and opening of one entry. */
function describe(item: PublishedEntry): string {
	const { data } = item.entry;
	const field = BODY_FIELDS.find((f) => data[f] !== undefined) ?? Object.keys(data).find((f) => Array.isArray(data[f]));
	const body = field ? bodyToText(data[field]) : "";
	const lines = body.split(/\n+/).map((line) => line.trim()).filter(Boolean);
	const headings = lines.filter((l) => /^#{1,4}\s/.test(l)).slice(0, 8).map((l) => l.replace(/^#+\s*/, ""));
	const opening = lines.filter((l) => !/^#{1,6}\s/.test(l)).join(" ").slice(0, 300);
	const summary = SUMMARY_FIELDS.map((f) => data[f]).find((v) => typeof v === "string" && v.trim()) as string | undefined;
	return [
		`- ${entryTitle(item) || item.path} (${item.path})`,
		summary && `  Summary: ${summary.slice(0, 200)}`,
		headings.length ? `  Headings: ${headings.join("; ")}` : "",
		opening && `  Opening: ${opening}`,
	]
		.filter(Boolean)
		.join("\n");
}

function searchData(pages: PageSnapshot[], queries: QuerySnapshot[]): string {
	const landing = pages.filter((p) => p.ga4).sort((a, b) => b.ga4!.sessions - a.ga4!.sessions).slice(0, 15);
	return [
		queries.length && `Top search queries (clicks, impressions):\n${queries.map((q) => `${q.query} (${q.clicks}, ${q.impressions})`).join("\n")}`,
		pages.length && `Top pages in search (clicks):\n${pages.map((p) => `${p.path} (${p.clicks})`).join("\n")}`,
		landing.length && `Top landing pages from organic search (sessions, key events):\n${landing.map((p) => `${p.path} (${p.ga4!.sessions}, ${p.ga4!.keyEvents})`).join("\n")}`,
	]
		.filter(Boolean)
		.join("\n\n");
}

export async function learnSite(ctx: PluginContext): Promise<string> {
	const s = await loadSettings(ctx);
	const db = store(ctx);
	const [{ entries }, pages, queries] = await Promise.all([
		listPublished(ctx, s.trackedCollections),
		db.pages.query({ orderBy: { clicks: "desc" }, limit: 30 }),
		db.queries.query({ orderBy: { clicks: "desc" }, limit: 60 }),
	]);
	if (!entries.length && !queries.items.length) {
		throw new Error("Nothing to analyze yet: publish a post in a tracked collection, or sync Search Console");
	}
	const newest = [...entries].sort((a, b) => (b.entry.publishedAt ?? "").localeCompare(a.entry.publishedAt ?? "")).slice(0, MAX_ENTRIES);
	const content = newest.map(describe).join("\n").slice(0, MAX_CONTENT);
	type Learned = Pick<SiteProfile, "summary" | "audience" | Exclude<ListField, "competitors">> & { competitors: Rated[] };
	const result = await complete<Learned>(ctx, s, {
		system: `You are an SEO strategist studying one website. Write in language "${s.languageCode}". Say only what the data supports. ${UNTRUSTED_NOTE}`,
		maxTokens: 3000,
		schema: object({
			summary: string,
			audience: string,
			products: array(string),
			pillars: array(string),
			brandTerms: array(string),
			seedKeywords: array(string),
			competitors: ratedSchema,
		}),
		user: `Describe the website ${s.targetDomain || "below"}.
summary: what it is and does, 2 or 3 sentences.
audience: who it is for, 1 or 2 sentences.
products: its products or services, empty if none are shown.
pillars: 3 to ${LIMITS.pillars} topic areas its content should own, 1 to 4 words each.
brandTerms: its own brand and product names only, never general words.
seedKeywords: 10 to ${LIMITS.seedKeywords} search phrases potential visitors would type, lowercase.
competitors: up to ${LIMITS.competitors} domains of likely competitors, only real ones you are confident of, each with a score.
${SCORE_RULE}
<data>
Published content:
${content || "(none)"}

${searchData(pages.items.map((r) => r.data), queries.items.map((r) => r.data))}
</data>`,
	});
	const profile: SiteProfile = {
		updatedAt: now(),
		reviewedAt: "",
		entries: entries.length,
		summary: cleanText(result.summary).slice(0, 800),
		audience: cleanText(result.audience).slice(0, 500),
		products: cleanList(result.products, LIMITS.products),
		pillars: cleanList(result.pillars, LIMITS.pillars),
		brandTerms: cleanList(result.brandTerms, LIMITS.brandTerms),
		seedKeywords: cleanList(result.seedKeywords.map((k) => k.toLowerCase()), LIMITS.seedKeywords),
		competitors: domains(result.competitors.map((c) => c.domain ?? ""), s.targetDomain),
	};
	if (!profile.summary) throw new Error("The model returned an empty profile. Try again.");
	await ctx.kv.set(PROFILE_KEY, profile);
	await saveCompetitorScores(ctx, result.competitors);
	await fillBrandTerms(ctx, profile);
	return `Analyzed ${newest.length} post(s) and ${queries.items.length} search queries`;
}

/** Brand terms typed in Settings are never overwritten. */
async function fillBrandTerms(ctx: PluginContext, profile: SiteProfile): Promise<void> {
	const s = await loadSettings(ctx);
	if (!s.brandTerms.length && profile.brandTerms.length) await ctx.settings.set("brandTerms", profile.brandTerms.join(", "));
}

/** Save a person's edits. Without values, only mark the profile as reviewed. */
export async function saveProfile(ctx: PluginContext, values: Record<string, unknown>): Promise<void> {
	const profile = await getProfile(ctx);
	if (!profile) throw new Error("Analyze your site first");
	const { targetDomain } = await loadSettings(ctx);
	const next: SiteProfile = { ...profile, reviewedAt: now() };
	for (const key of ["summary", "audience"] as const) {
		const value = values[key];
		if (typeof value === "string") next[key] = cleanText(value).slice(0, 800);
	}
	for (const key of Object.keys(LIMITS) as ListField[]) {
		const value = values[key];
		if (typeof value !== "string") continue;
		const items = value.split(/[,\n]/);
		next[key] = key === "competitors" ? domains(items, targetDomain) : cleanList(items, LIMITS[key]);
	}
	await ctx.kv.set(PROFILE_KEY, next);
	await fillBrandTerms(ctx, next);
}

/** The profile as prompt context. Empty without one. */
export function profileText(profile: SiteProfile | null): string {
	if (!profile) return "";
	return [
		"About our site (reference for tone, audience and products):",
		profile.summary,
		profile.audience && `Audience: ${profile.audience}`,
		profile.products.length ? `Products and services: ${profile.products.join(", ")}` : "",
		profile.pillars.length ? `Topic pillars: ${profile.pillars.join(", ")}` : "",
	]
		.filter(Boolean)
		.join("\n");
}
