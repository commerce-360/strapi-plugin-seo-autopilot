/** Keyword research with LLM clustering, the topic map and AI visibility. */
import type { PluginContext } from "emdash";
import { cleanText } from "../lib/blocks";
import { errorMessage } from "../lib/http";
import { terms } from "../lib/links";
import { loadSettings, normalizeDomain } from "../lib/settings";
import { newId, now, store } from "../lib/store";
import type { AiVisibility, Cluster, Keyword, QuerySnapshot, Research, Settings } from "../types";
import { UNTRUSTED_NOTE } from "./ai-writer";
import { contentGap, keywordSuggestions, llmMentions, relatedKeywords, serp } from "./treg";
import { listCompetitors } from "./insights";
import { array, complete, object, string } from "./llm";
import { getProfile, profileText } from "./profile";

export const VISIBILITY_KEY = "research:visibility";
const MAX_KEYWORDS = 50;
const MAX_TARGETS = 10;

export function uniqueKeywords(list: Keyword[]): Keyword[] {
	const seen = new Map<string, Keyword>();
	for (const item of list) if (!seen.has(item.keyword.toLowerCase())) seen.set(item.keyword.toLowerCase(), item);
	return [...seen.values()].sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0)).slice(0, MAX_KEYWORDS);
}

/** Grouping by shared words, used when there is no LLM. */
export function wordClusters(keywords: Keyword[]): Cluster[] {
	const clusters: Cluster[] = [];
	const words = (k: string) => new Set(terms(k).filter((w) => w.length > 3));
	for (const keyword of keywords) {
		const own = words(keyword.keyword);
		const home = clusters.find((c) => {
			const head = words(c.name);
			const shared = [...own].filter((w) => head.has(w)).length;
			return shared && shared >= Math.min(own.size, head.size) * 0.6;
		});
		if (home) home.keywords.push(keyword);
		else clusters.push({ name: keyword.keyword, intent: keyword.intent, keywords: [keyword] });
	}
	return clusters;
}

async function clusterKeywords(ctx: PluginContext, s: Settings, keywords: Keyword[]): Promise<Cluster[]> {
	if (!s.llmApiKey || keywords.length < 3) return wordClusters(keywords);
	try {
		const result = await complete<{ clusters: { name: string; intent: string; keywords: number[] }[] }>(ctx, s, {
			system: `You are an SEO strategist. ${UNTRUSTED_NOTE}\n${profileText(await getProfile(ctx))}`,
			maxTokens: 3000,
			schema: object({ clusters: array(object({ name: string, intent: string, keywords: array({ type: "integer" }) })) }),
			user: `Group these search keywords into topics that one page each could answer. Every number belongs to exactly one group.
name: the main keyword of the group, in the keywords' language. intent: informational, commercial, transactional or navigational.
<data>
${keywords.map((k, i) => `${i}. ${k.keyword}`).join("\n")}
</data>`,
		});
		const used = new Set<number>();
		const clusters = result.clusters.flatMap(({ name, intent, keywords: indexes }) => {
			const members = indexes.flatMap((i) => (keywords[i] && !used.has(i) && used.add(i) ? [keywords[i]!] : []));
			return members.length ? [{ name: cleanText(name) || members[0]!.keyword, intent: cleanText(intent) || null, keywords: members }] : [];
		});
		const rest = keywords.filter((_, i) => !used.has(i));
		return [...clusters, ...wordClusters(rest)];
	} catch (error) {
		// The research itself is already paid for, so it is kept.
		ctx.log.warn("Keyword clustering failed", { error: errorMessage(error) });
		return wordClusters(keywords);
	}
}

export async function runResearch(ctx: PluginContext, query: string): Promise<void> {
	const s = await loadSettings(ctx);
	const isUrl = /^https?:\/\//i.test(query) || /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(query);
	let keywords: Keyword[];
	if (isUrl) keywords = (await contentGap(ctx, s, normalizeDomain(query))).keywords;
	else {
		const [suggested, related] = await Promise.all([keywordSuggestions(ctx, s, query), relatedKeywords(ctx, s, query)]);
		keywords = [...suggested, ...related];
	}
	keywords = uniqueKeywords(keywords);
	const primary = isUrl ? keywords[0]?.keyword : query;
	const results = primary ? await serp(ctx, s, primary) : { organic: [], questions: [] };
	const research: Research = {
		createdAt: now(),
		seed: query,
		source: isUrl ? "competitor" : "keyword",
		keywords,
		clusters: await clusterKeywords(ctx, s, keywords),
		serp: results.organic.slice(0, 5),
		questions: results.questions.slice(0, 10),
		...(results.aiOverview ? { aiOverview: results.aiOverview } : {}),
	};
	await store(ctx).research.put(newId(), research);
}

export type TopicState = "covered" | "weak" | "gap";

export interface Topic {
	/** `researchId|clusterIndex` */
	key: string;
	name: string;
	intent: string | null;
	keywords: string[];
	volume: number;
	difficulty: number | null;
	state: TopicState;
	/** Best position any of our pages has for a keyword in the cluster. */
	position: number | null;
	path: string;
}

/** Covered: one of our pages ranks for it. Weak: only below position 20. Gap: nothing ranks. */
export function describeCluster(cluster: Cluster, key: string, queries: Map<string, QuerySnapshot>): Topic {
	const ours = cluster.keywords
		.flatMap((k) => queries.get(k.keyword.toLowerCase()) ?? [])
		.sort((a, b) => a.position - b.position)[0];
	const difficulties = cluster.keywords.flatMap((k) => (k.difficulty === null ? [] : [k.difficulty]));
	return {
		key,
		name: cluster.name,
		intent: cluster.intent,
		keywords: cluster.keywords.map((k) => k.keyword),
		volume: cluster.keywords.reduce((sum, k) => sum + (k.volume ?? 0), 0),
		difficulty: difficulties.length ? Math.round(difficulties.reduce((a, b) => a + b, 0) / difficulties.length) : null,
		state: !ours ? "gap" : ours.position > 20 ? "weak" : "covered",
		position: ours?.position ?? null,
		path: ours?.bestPath ?? "",
	};
}

/** Brand terms and our domain next to the saved competitors. */
export async function refreshVisibility(ctx: PluginContext): Promise<void> {
	const [s, competitors] = await Promise.all([loadSettings(ctx), listCompetitors(ctx)]);
	if (!s.targetDomain) throw new Error("Set the site URL in the CMS settings");
	const brands = s.brandTerms.length ? s.brandTerms : [s.targetDomain.split(".")[0]!];
	const targets = [
		{ name: s.targetDomain, entity: { domain: s.targetDomain } },
		...competitors.map((c) => ({ name: c.domain, entity: { domain: c.domain } })),
		...brands.map((term) => ({ name: `"${term}"`, entity: { keyword: term } })),
	].slice(0, MAX_TARGETS);
	if (targets.length < 2) throw new Error("Add a brand term or a competitor to compare with");
	const visibility: AiVisibility = { updatedAt: now(), rows: await llmMentions(ctx, s, targets) };
	await ctx.kv.set(VISIBILITY_KEY, visibility);
}
