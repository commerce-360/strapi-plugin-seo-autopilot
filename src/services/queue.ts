/**
 * The content queue: keywords waiting for a weekly slot. Each slot takes the first item and starts
 * its writer job. Nothing runs until a person chooses days.
 */
import type { PluginContext } from "emdash";
import { cleanText } from "../lib/blocks";
import { errorMessage } from "../lib/http";
import { latestSlot } from "../lib/slots";
import { newId, now, store, updateKv } from "../lib/store";
import type { ArticleFormat, ContentQueue, QueueItem } from "../types";
import { DEFAULT_SECTIONS, MAX_SECTIONS } from "./ai-writer";
import { overlap, SAME_KEYWORD } from "../lib/autopilot";
import { loadSettings } from "../lib/settings";
import { emptyPost, patchPost, readPosts, trackDraft } from "./autopilot";
import { enqueue, startAudit } from "./jobs";
import { findOpportunities, loadOpportunityData } from "./opportunities";

const QUEUE_KEY = "queue";
export const MAX_QUEUED = 100;
const MAX_SENT = 20;
const MAX_CLUSTER = 12;
/** A slot missed for longer, such as while cron was down, is let go. */
const LATE_MS = 86_400_000;

export const EMPTY_QUEUE: ContentQueue = {
	paused: false,
	days: [],
	hour: 9,
	format: "article",
	sections: DEFAULT_SECTIONS,
	autoFill: false,
	fillBelow: 3,
	autoPublish: false,
	holdHours: 12,
	maxPerWeek: 2,
	autoRefresh: false,
	lastSlot: 0,
	items: [],
	sent: [],
};

/** Queues saved before a setting existed get its default. */
export const readQueue = async (ctx: PluginContext): Promise<ContentQueue> => ({
	...EMPTY_QUEUE,
	...(await ctx.kv.get<ContentQueue>(QUEUE_KEY)),
});

const change = (ctx: PluginContext, apply: (queue: ContentQueue) => ContentQueue) =>
	updateKv(ctx, QUEUE_KEY, EMPTY_QUEUE, (stored) => apply({ ...EMPTY_QUEUE, ...stored }));

/** The same post, or the same new keyword, is queued once. */
const identity = (item: Pick<QueueItem, "keyword" | "postKey">) => item.postKey || item.keyword.toLowerCase();

export type NewItem = Pick<QueueItem, "keyword"> & Partial<Pick<QueueItem, "cluster" | "postKey" | "gain" | "intent" | "auto">>;

/** Returns how many were added: repeats and anything over the limit are left out. */
export async function addToQueue(ctx: PluginContext, items: NewItem[], first = false): Promise<number> {
	let added = 0;
	await change(ctx, (queue) => {
		const seen = new Set(queue.items.map(identity));
		const fresh: QueueItem[] = [];
		for (const item of items) {
			const keyword = cleanText(item.keyword).slice(0, 200);
			const postKey = item.postKey ?? "";
			if (!keyword || queue.items.length + fresh.length >= MAX_QUEUED) continue;
			const key = identity({ keyword, postKey });
			if (seen.has(key)) continue;
			seen.add(key);
			const cluster = (item.cluster ?? []).map((k) => cleanText(k).slice(0, 200)).filter(Boolean).slice(0, MAX_CLUSTER);
			fresh.push({
				id: newId(),
				keyword,
				cluster,
				postKey,
				addedAt: now(),
				...(item.gain != null ? { gain: item.gain } : {}),
				...(item.intent ? { intent: item.intent } : {}),
				...(item.auto ? { auto: true } : {}),
			});
		}
		added = fresh.length;
		return { ...queue, items: first ? [...fresh, ...queue.items] : [...queue.items, ...fresh] };
	});
	return added;
}

export const removeFromQueue = (ctx: PluginContext, id: string) =>
	change(ctx, (queue) => ({ ...queue, items: queue.items.filter((item) => item.id !== id) }));

/** `by` -1 moves an item earlier, 1 later. */
export const moveInQueue = (ctx: PluginContext, id: string, by: -1 | 1) =>
	change(ctx, (queue) => {
		const from = queue.items.findIndex((item) => item.id === id);
		const to = from + by;
		if (from < 0 || to < 0 || to >= queue.items.length) return queue;
		const items = [...queue.items];
		[items[from], items[to]] = [items[to]!, items[from]!];
		return { ...queue, items };
	});

/** Settings of the autopilot, each bounded. */
export const saveAutomation = (
	ctx: PluginContext,
	input: { autoFill: boolean; fillBelow: number; autoPublish: boolean; holdHours: number; maxPerWeek: number; autoRefresh: boolean },
) => {
	const within = (value: number, min: number, max: number, fallback: number) =>
		Number.isFinite(value) ? Math.min(Math.max(Math.round(value), min), max) : fallback;
	return change(ctx, (queue) => ({
		...queue,
		autoFill: input.autoFill,
		fillBelow: within(input.fillBelow, 1, 10, EMPTY_QUEUE.fillBelow),
		autoPublish: input.autoPublish,
		holdHours: within(input.holdHours, 0, 168, EMPTY_QUEUE.holdHours),
		maxPerWeek: within(input.maxPerWeek, 1, 14, EMPTY_QUEUE.maxPerWeek),
		autoRefresh: input.autoRefresh,
	}));
};

export const pauseQueue = (ctx: PluginContext, paused: boolean) =>
	change(ctx, (queue) => ({ ...queue, paused, lastSlot: latestSlot(queue.days, queue.hour) ?? 0 }));

export async function saveSchedule(
	ctx: PluginContext,
	input: { days: number[]; hour: number; format: ArticleFormat; sections: number },
): Promise<void> {
	const days = [...new Set(input.days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
	const hour = Number.isInteger(input.hour) && input.hour >= 0 && input.hour <= 23 ? input.hour : EMPTY_QUEUE.hour;
	const sections = Math.min(Math.max(Math.round(input.sections) || DEFAULT_SECTIONS, 1), MAX_SECTIONS);
	// A slot already under way under the new times is not run: the first run is the next one.
	await change(ctx, (queue) => ({ ...queue, days, hour, format: input.format, sections, lastSlot: latestSlot(days, hour) ?? 0 }));
}

/** Start the writer job of an item already taken off the queue, and record what happened. */
async function start(ctx: PluginContext, queue: ContentQueue, item: QueueItem): Promise<string> {
	let jobId = "";
	let error = "";
	try {
		if (item.postKey) {
			const post = await store(ctx).tracked.get(item.postKey);
			if (!post?.entryId) throw new Error("That post is no longer listed");
			jobId = await startAudit(ctx, item.postKey, { ...post, keyword: item.keyword });
			// The refresh of a post the autopilot follows is applied when it is done.
			if (item.auto) {
				const followed = (await readPosts(ctx)).find((p) => `${p.collection}:${p.entryId}` === item.postKey);
				if (followed) await patchPost(ctx, followed.id, { refreshJobId: jobId });
			}
		} else {
			jobId = await enqueue(ctx, {
				kind: "draft",
				keyword: item.keyword,
				format: queue.format,
				sections: queue.sections,
				notes: "",
				cluster: item.cluster.map((keyword) => ({ keyword, volume: null, difficulty: null, intent: null })),
			});
			await trackDraft(ctx, emptyPost({ id: jobId, keyword: item.keyword, intent: item.intent ?? null, gain: item.gain ?? null, startedAt: now() }));
		}
	} catch (e) {
		error = errorMessage(e).slice(0, 300);
	}
	const entry = { ...item, startedAt: now(), jobId, error };
	await change(ctx, (value) => ({ ...value, sent: [entry, ...value.sent].slice(0, MAX_SENT) }));
	return error ? `Not started, "${item.keyword}": ${error}` : `Started "${item.keyword}"`;
}

/** Start one item now, outside the schedule. */
export async function runQueued(ctx: PluginContext, id: string): Promise<string> {
	let taken: QueueItem | undefined;
	const queue = await change(ctx, (value) => {
		taken = value.items.find((item) => item.id === id);
		return { ...value, items: value.items.filter((item) => item.id !== id) };
	});
	return taken ? start(ctx, queue, taken) : "That item is no longer queued";
}

/** Rules whose rows the autopilot may queue: each has an estimate and a writer action. */
const FILLED_RULES = new Set(["low_hanging", "serp_feature", "declining", "easy_win", "gap"]);
/** A refreshed post is left alone for this long. */
const REFRESH_PAUSE_MS = 60 * 86_400_000;

/**
 * Top the queue up from the best opportunities. A new article is skipped when we already have a post
 * or a queued item on much the same keyword, and a post is refreshed at most once in 60 days.
 */
async function fillQueue(ctx: PluginContext, queue: ContentQueue): Promise<number> {
	const need = queue.fillBelow - queue.items.length;
	if (!queue.autoFill || queue.paused || !queue.days.length || need <= 0) return 0;
	const s = await loadSettings(ctx);
	const data = await loadOpportunityData(ctx, s);
	const followed = await readPosts(ctx);
	const covered = [
		...data.posts.map((p) => p.data.keyword),
		...queue.items.map((i) => i.keyword),
		...queue.items.flatMap((i) => i.cluster),
		...queue.sent.map((i) => i.keyword),
		...followed.map((p) => p.keyword),
	].filter(Boolean);
	const touched = new Set([
		...queue.items.map((i) => i.postKey),
		...queue.sent.filter((i) => Date.now() - Date.parse(i.startedAt) < REFRESH_PAUSE_MS).map((i) => i.postKey),
	]);
	const rows = findOpportunities(data)
		.filter((list) => FILLED_RULES.has(list.rule))
		.flatMap((list) => list.items)
		.filter((row) => row.gain && row.gain > 0)
		.sort((a, b) => b.size - a.size);
	const picked: NewItem[] = [];
	for (const row of rows) {
		const action = row.actions.find((a) => a.type === "writer");
		if (action?.type !== "writer" || picked.length >= need) continue;
		const postKey = action.refresh ?? "";
		const fresh = postKey ? !touched.has(postKey) : !covered.some((keyword) => overlap(keyword, action.keyword) >= SAME_KEYWORD);
		if (!fresh) continue;
		picked.push({ keyword: action.keyword, cluster: action.cluster, postKey, gain: row.gain, intent: row.metrics.intent, auto: true });
		covered.push(action.keyword, ...(action.cluster ?? []));
		if (postKey) touched.add(postKey);
	}
	return addToQueue(ctx, picked);
}

/** The cron step: when a new slot has started, start the first item. */
export async function queueStep(ctx: PluginContext): Promise<string> {
	const filled = await fillQueue(ctx, await readQueue(ctx)).catch((e) => {
		ctx.log.warn("Queue fill failed", { error: errorMessage(e) });
		return 0;
	});
	const note = filled ? ` Added ${filled} from opportunities.` : "";
	return `${await startDue(ctx)}${note}`;
}

async function startDue(ctx: PluginContext): Promise<string> {
	const due = (queue: ContentQueue) => {
		const slot = queue.paused ? null : latestSlot(queue.days, queue.hour);
		return slot !== null && slot > queue.lastSlot ? slot : null;
	};
	if (due(await readQueue(ctx)) === null) return "No slot due";
	let taken: QueueItem | undefined;
	// The slot is claimed and the item taken in one write, so overlapping runs start it once.
	const queue = await change(ctx, (value) => {
		taken = undefined;
		const slot = due(value);
		if (slot === null) return value;
		if (Date.now() - slot > LATE_MS) return { ...value, lastSlot: slot };
		taken = value.items[0];
		return { ...value, lastSlot: slot, items: value.items.slice(1) };
	});
	return taken ? start(ctx, queue, taken) : "Nothing queued for this slot";
}
