/** Named keyword lists, and tracking keywords that belong to no post. */
import type { PluginContext } from "emdash";
import { cleanText } from "../lib/blocks";
import { hashId, newId, now, store, updateKv } from "../lib/store";
import type { Keyword, KeywordList, TrackedPost } from "../types";

const LISTS_KEY = "lists";
const MAX_LISTS = 20;
const MAX_KEYWORDS = 200;
/** Never due for URL Inspection: a keyword has no URL. */
const NEVER = "9999-12-31";

export const readLists = async (ctx: PluginContext) => (await ctx.kv.get<KeywordList[]>(LISTS_KEY)) ?? [];

const change = (ctx: PluginContext, apply: (lists: KeywordList[]) => KeywordList[]) => updateKv(ctx, LISTS_KEY, [], apply);

/** Add keywords to the list of that name, creating the list when it is new. */
export async function saveToList(ctx: PluginContext, name: string, keywords: Keyword[]): Promise<string> {
	const title = cleanText(name).slice(0, 80) || "Saved";
	await change(ctx, (lists) => {
		const index = lists.findIndex((l) => l.name.toLowerCase() === title.toLowerCase());
		const list = lists[index] ?? { id: newId(), name: title, createdAt: now(), keywords: [] };
		if (index < 0 && lists.length >= MAX_LISTS) throw new Error(`Delete a list first (maximum ${MAX_LISTS})`);
		const seen = new Set(list.keywords.map((k) => k.keyword.toLowerCase()));
		const fresh = keywords.filter((k) => !seen.has(k.keyword.toLowerCase()) && seen.add(k.keyword.toLowerCase()));
		if (!fresh.length) return lists;
		if (list.keywords.length >= MAX_KEYWORDS) throw new Error(`"${list.name}" is full (${MAX_KEYWORDS} keywords)`);
		const next = { ...list, keywords: [...list.keywords, ...fresh].slice(0, MAX_KEYWORDS) };
		return index < 0 ? [...lists, next] : lists.map((l, i) => (i === index ? next : l));
	});
	return title;
}

export const removeFromList = (ctx: PluginContext, id: string, keyword: string) =>
	change(ctx, (lists) => lists.map((l) => (l.id === id ? { ...l, keywords: l.keywords.filter((k) => k.keyword !== keyword) } : l)));

export const deleteList = (ctx: PluginContext, id: string) => change(ctx, (lists) => lists.filter((l) => l.id !== id));

/** Track keywords daily. One already tracked by a post or on its own is left alone. */
export async function trackKeywords(ctx: PluginContext, keywords: string[]): Promise<number> {
	const { tracked } = store(ctx);
	const { items } = await tracked.query({ where: { tracking: true }, limit: 100 });
	const active = new Set(items.map((r) => r.data.keyword.toLowerCase()));
	let added = 0;
	for (const text of keywords.slice(0, MAX_KEYWORDS)) {
		const keyword = text.trim().toLowerCase();
		if (!keyword || active.has(keyword)) continue;
		active.add(keyword);
		const record: TrackedPost = {
			collection: "",
			entryId: "",
			title: keyword,
			slug: "",
			url: "",
			keyword,
			keywordManual: true,
			tracking: true,
			position: null,
			delta7: null,
			delta30: null,
			history: [],
			taskId: "",
			inspectedAt: NEVER,
			createdAt: now(),
			lastCheckedAt: "",
		};
		await tracked.put(`kw:${hashId(keyword)}`, record);
		added++;
	}
	return added;
}
