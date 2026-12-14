/** Brand mentions across the web (Treg Content Analysis), kept as rows with a read/saved/ignored flag. */
import type { PluginContext } from "emdash";
import { loadSettings } from "../lib/settings";
import { hashId, now, queryAll, store, updateKv } from "../lib/store";
import { object, string, complete } from "./llm";
import { contentCitations, type ContentCitation } from "./treg";
import { getProfile } from "./profile";
import type { Mention, MentionFlags, MentionKind, Sentiment } from "../types";

export const FLAGS_KEY = "mentions:flags";
export const UNREAD_KEY = "mentions:unread";
export const REFRESHED_KEY = "mentions:refreshed";
/** Per brand term. Treg bills per returned row. */
const PER_TERM = 50;
const MAX_TERMS = 3;
const KEEP = 500;

export const mentionId = (url: string) => hashId(url);

const PLATFORMS: [RegExp, string][] = [
	[/(^|\.)reddit\.com$/, "Reddit"],
	[/(^|\.)(x|twitter)\.com$/, "X"],
	[/(^|\.)(google|g)\.[a-z.]+$/, "Google"],
	[/(^|\.)(news\.ycombinator|ycombinator)\.com$/, "Hacker News"],
	[/(^|\.)(linkedin|facebook|instagram|youtube|medium|quora|stackexchange|stackoverflow|producthunt|trustpilot|g2|capterra)\.com$/, ""],
];

/** Where it was posted: a named platform, "Forums" for discussion boards, else "Other". */
export function platformOf(domain: string, types: string[]): string {
	const host = domain.toLowerCase().replace(/^www\./, "");
	for (const [pattern, name] of PLATFORMS) {
		if (pattern.test(host)) return name || host.split(".").at(-2)!.replace(/^./, (c) => c.toUpperCase());
	}
	return types.includes("message-boards") ? "Forums" : "Other";
}

/** A fixed reading of the text, not a model's: question marks and cue words. */
export function kindOf(text: string): MentionKind {
	const lower = text.toLowerCase();
	if (/\?\s*$|\?[\s"')]|^(how|what|why|which|is|are|can|does|should|anyone|has anyone)\b/.test(lower)) return "question";
	if (/\b(recommend|alternative to|switch(ed)? to|better than|worth it|go with|try )/.test(lower)) return "recommendation";
	if (/\b(review|rating|stars?|pros and cons|i used|i've used|my experience)\b/.test(lower)) return "review";
	return "discussion";
}

export function sentimentOf(s: ContentCitation["sentiments"]): { sentiment: Sentiment; confidence: number } {
	const best = (["positive", "negative", "neutral"] as const).reduce((a, b) => (s[b] > s[a] ? b : a), "neutral" as Sentiment);
	return { sentiment: best, confidence: s[best] };
}

/** Brand terms from Settings and the site profile. */
export async function brandTerms(ctx: PluginContext): Promise<string[]> {
	const [s, profile] = await Promise.all([loadSettings(ctx), getProfile(ctx)]);
	const all = [...s.brandTerms, ...(profile?.brandTerms ?? [])].map((t) => t.trim()).filter(Boolean);
	return [...new Map(all.map((t) => [t.toLowerCase(), t])).values()].slice(0, MAX_TERMS);
}

export const toMention = (c: ContentCitation, terms: string[], found: string): Mention => {
	const text = `${c.title} ${c.snippet}`;
	const hits = terms.filter((t) => text.toLowerCase().includes(t.toLowerCase()));
	return {
		url: c.url,
		domain: c.domain,
		platform: platformOf(c.domain, c.pageTypes),
		title: c.title,
		author: c.author,
		snippet: c.snippet,
		publishedAt: c.publishedAt || c.fetchedAt,
		...sentimentOf(c.sentiments),
		kind: kindOf(text),
		terms: hits.length ? hits : [found],
		rank: c.rank,
		fetchedAt: c.fetchedAt || now(),
	};
};

export async function refreshMentions(ctx: PluginContext): Promise<string> {
	const s = await loadSettings(ctx);
	const terms = await brandTerms(ctx);
	if (!terms.length) return "Add brand terms in Settings, or analyze the site, first";
	const db = store(ctx);
	const found = new Map<string, Mention>();
	for (const term of terms) {
		for (const citation of await contentCitations(ctx, s, term, PER_TERM)) {
			if (found.has(citation.url)) continue;
			found.set(citation.url, toMention(citation, terms, term));
		}
	}
	const rows = [...found.values()].map((m) => ({ id: mentionId(m.url), data: m }));
	for (let i = 0; i < rows.length; i += 50) await db.mentions.putMany(rows.slice(i, i + 50));
	// Older rows beyond the cap go, never ones the user saved.
	const all = await queryAll(db.mentions, { orderBy: { publishedAt: "desc" } }, 2_000);
	const flags = (await ctx.kv.get<Record<string, MentionFlags>>(FLAGS_KEY)) ?? {};
	const drop = all.slice(KEEP).filter((r) => !flags[r.id]?.saved).map((r) => r.id);
	for (let i = 0; i < drop.length; i += 50) await db.mentions.deleteMany(drop.slice(i, i + 50));
	await ctx.kv.set(REFRESHED_KEY, { at: now(), terms });
	await saveUnread(ctx);
	return `Found ${rows.length} mention${rows.length === 1 ? "" : "s"} of ${terms.join(", ")}`;
}

/** Mentions nobody has read or ignored, kept in one number so the top bar can show it cheaply. */
async function saveUnread(ctx: PluginContext): Promise<void> {
	const [rows, flags] = await Promise.all([queryAll(store(ctx).mentions, {}, 2_000), ctx.kv.get<Record<string, MentionFlags>>(FLAGS_KEY)]);
	await ctx.kv.set(UNREAD_KEY, rows.filter((r) => !flags?.[r.id]?.read && !flags?.[r.id]?.ignored).length);
}

export async function flagMention(ctx: PluginContext, id: string, change: MentionFlags): Promise<void> {
	await updateKv<Record<string, MentionFlags>>(ctx, FLAGS_KEY, {}, (all) => ({ ...all, [id]: { ...all[id], ...change } }));
	await saveUnread(ctx);
}

export async function suggestReply(ctx: PluginContext, id: string): Promise<{ summary: string; reply: string }> {
	const [s, row, profile] = await Promise.all([loadSettings(ctx), store(ctx).mentions.get(id), getProfile(ctx)]);
	if (!row) throw new Error("Mention not found");
	return complete<{ summary: string; reply: string }>(ctx, s, {
		system: "You help a brand respond to public mentions. Be brief, honest and never promotional. Do not invent facts about the product.",
		user: `Brand: ${s.targetDomain}. ${profile?.summary ?? ""}\n\nA ${row.kind} on ${row.platform} (${row.sentiment}):\n"${row.snippet}"\n\nSummarize it in one sentence and suggest a reply a person could post.`,
		schema: object({ summary: string, reply: string }),
		maxTokens: 400,
	});
}
