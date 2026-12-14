/**
 * The content queue: each weekly slot starts its reserved item or an eligible automatic item.
 */
import type { PluginContext } from "emdash";
import { cleanText } from "../lib/blocks";
import { errorMessage } from "../lib/http";
import { DAY_MS, isQueueSlot, lastQueueSlot, normalizeQueueSchedule, queueSchedule, queueSlotPlan, queueSlotsBetween, queueTimeZone } from "../lib/queue-schedule";
import { normalizeTimeZone } from "../lib/queue-time-zone";
import { currentWritingFormat, writingFormats } from "../lib/writing-formats";
import { newId, now, store, updateKv } from "../lib/store";
import type { ArticleFormat, ContentQueue, QueueItem } from "../types";
import { DEFAULT_SECTIONS, MAX_SECTIONS } from "./ai-writer";
import { overlap, SAME_KEYWORD } from "../lib/autopilot";
import { loadSettings } from "../lib/settings";
import { emptyPost, patchPost, readPosts, trackDraft } from "./autopilot";
import { enqueue, startAudit } from "./jobs";
import { findOpportunities, loadOpportunityData } from "./opportunities";
import { readResearchIdeas } from "./queue-research";
import type { SaveScheduleInput } from "./queue-types";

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
export async function addToQueue(ctx: PluginContext, items: NewItem[], first = false, refill = false): Promise<number> {
	let added = 0;
	await change(ctx, (queue) => {
		const capacity = refill ? Math.min(queue.fillBelow, MAX_QUEUED) : MAX_QUEUED;
		if (refill && (!queue.autoFill || queue.paused || !queueSchedule(queue).length)) {
			added = 0;
			return queue;
		}
		const seen = new Set(queue.items.map(identity));
		const fresh: QueueItem[] = [];
		for (const item of items) {
			const keyword = cleanText(item.keyword).slice(0, 200);
			const postKey = item.postKey ?? "";
			if (!keyword || queue.items.length + fresh.length >= capacity) continue;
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

/** Move one step or place the item at another keyword's position. */
export const moveInQueue = (ctx: PluginContext, id: string, destination: -1 | 1 | string) =>
	change(ctx, (queue) => {
		const from = queue.items.findIndex((item) => item.id === id);
		const to = typeof destination === "string"
			? queue.items.findIndex((item) => item.id === destination)
			: from + destination;
		if (from < 0 || to < 0 || to >= queue.items.length || from === to) return queue;
		const items = [...queue.items];
		const [item] = items.splice(from, 1);
		items.splice(to, 0, item!);
		return { ...queue, items };
	});

/** Settings of the autopilot, each bounded. */
export const saveAutomation = (
	ctx: PluginContext,
	input: { autoFill: boolean; autoResearch?: boolean; fillBelow: number; autoPublish: boolean; holdHours: number; maxPerWeek: number; autoRefresh: boolean },
) => {
	const within = (value: number, min: number, max: number, fallback: number) =>
		Number.isFinite(value) ? Math.min(Math.max(Math.round(value), min), max) : fallback;
	return change(ctx, (queue) => ({
		...queue,
		autoFill: input.autoFill,
		autoResearch: input.autoResearch ?? queue.autoResearch ?? false,
		fillBelow: within(input.fillBelow, 1, 10, EMPTY_QUEUE.fillBelow),
		autoPublish: input.autoPublish,
		holdHours: within(input.holdHours, 0, 168, EMPTY_QUEUE.holdHours),
		maxPerWeek: within(input.maxPerWeek, 1, 14, EMPTY_QUEUE.maxPerWeek),
		autoRefresh: input.autoRefresh,
	}));
};

export const pauseQueue = (ctx: PluginContext, paused: boolean) =>
	change(ctx, (queue) => {
		const lastSlot = lastQueueSlot(queueSchedule(queue), Date.now(), queueTimeZone(queue));
		return {
			...queue, paused, lastSlot,
			items: queue.items.map((item) => item.scheduledAt != null && item.scheduledAt <= lastSlot
				? { ...item, scheduledAt: null } : item),
		};
	});

export async function setQueueSlot(ctx: PluginContext, id: string, time: number | null): Promise<void> {
	await change(ctx, (queue) => {
		if (!queue.items.some((item) => item.id === id)) throw new Error("That item is no longer in the writing queue");
		if (time !== null) {
			if (time <= Math.max(Date.now(), queue.lastSlot) || !isQueueSlot(queueSchedule(queue), time, queueTimeZone(queue))) {
				throw new Error("Choose an available future slot");
			}
			if (queue.items.some((item) => item.id !== id && item.scheduledAt === time)) {
				throw new Error("That slot is already reserved");
			}
		}
		return { ...queue, items: queue.items.map((item) => item.id === id ? { ...item, scheduledAt: time } : item) };
	});
}

export async function saveSchedule(
	ctx: PluginContext,
	input: SaveScheduleInput,
): Promise<void> {
	const days = [...new Set(input.days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
	const hour = Number.isInteger(input.hour) && input.hour >= 0 && input.hour <= 23 ? input.hour : EMPTY_QUEUE.hour;
	const weeklySlots = input.weeklySlots === undefined ? undefined : normalizeQueueSchedule(input.weeklySlots);
	const timeZone = weeklySlots === undefined ? "UTC" : normalizeTimeZone(input.timeZone);
	const rules = weeklySlots ?? days.map((day) => ({ day, minute: hour * 60 }));
	const scheduledDays = [...new Set(rules.map((slot) => slot.day))].sort();
	const sections = Math.min(Math.max(Math.round(input.sections) || DEFAULT_SECTIONS, 1), MAX_SECTIONS);
	// A slot already under way under the new times is not run: the first run is the next one.
	await change(ctx, (queue) => {
		const previous = writingFormats(queue.formats, queue.format);
		const sameFormats = previous.length === input.formats.length && previous.every((format, index) => format === input.formats[index]);
		const writing = {
			sections,
			format: input.formats[0]!,
			formats: input.formats,
			formatCursor: sameFormats ? (queue.formatCursor ?? 0) : 0,
		};
		if (input.keepSchedule) return { ...queue, ...writing };
		const lastSlot = lastQueueSlot(rules, Date.now(), timeZone);
		const legacyDates: Record<string, number> = weeklySlots !== undefined && queue.weeklySlots === undefined
			? queueSlotPlan({ ...queue, paused: false }).assignments : {};
		return {
			...queue, ...writing, days: scheduledDays, hour: weeklySlots?.[0] ? Math.floor(weeklySlots[0].minute / 60) : hour,
			weeklySlots,
			scheduleTimeZone: weeklySlots === undefined ? undefined : timeZone,
			lastSlot,
			items: queue.items.map((item) => {
				const date = item.scheduledAt === undefined && !item.auto ? legacyDates[item.id] : item.scheduledAt;
				if (date == null) return item;
				if (date > lastSlot && isQueueSlot(rules, date, timeZone)) return { ...item, scheduledAt: date };
				return item.scheduledAt == null ? item : { ...item, scheduledAt: null };
			}),
		};
	});
}

/** Start the writer job of an item already taken off the queue, and record what happened. */
async function start(ctx: PluginContext, queue: ContentQueue, item: QueueItem, format: ArticleFormat): Promise<string> {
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
				format,
				imagePrompts: true,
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
	let format: ArticleFormat = "article";
	const queue = await change(ctx, (value) => {
		taken = value.items.find((item) => item.id === id);
		format = currentWritingFormat(value);
		return {
			...value,
			items: value.items.filter((item) => item.id !== id),
			formatCursor: (value.formatCursor ?? 0) + Number(Boolean(taken && !taken.postKey)),
		};
	});
	return taken ? start(ctx, queue, taken, format) : "That item is no longer queued";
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
	if (!queue.autoFill || queue.paused || !queueSchedule(queue).length || need <= 0) return 0;
	const s = await loadSettings(ctx);
	const data = await loadOpportunityData(ctx, s);
	if (queue.autoResearch) data.ideas.push(...await readResearchIdeas(ctx, s));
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
	return picked.length ? addToQueue(ctx, picked, false, true) : 0;
}

/** Try due writing slots every minute and keep opportunity filling on its 15-minute cadence. */
export async function queueStep(ctx: PluginContext): Promise<string> {
	const filled = new Date().getUTCMinutes() % 15 !== 0 ? 0 : await fillQueue(ctx, await readQueue(ctx)).catch((e) => {
		ctx.log.warn("Queue fill failed", { error: errorMessage(e) });
		return 0;
	});
	const note = filled ? ` Added ${filled} from opportunities.` : "";
	return `${await startDue(ctx)}${note}`;
}

async function startDue(ctx: PluginContext): Promise<string> {
	const time = Date.now();
	const due = await readQueue(ctx);
	if (due.paused || lastQueueSlot(queueSchedule(due), time, queueTimeZone(due)) <= due.lastSlot) return "No slot due";

	const started: string[] = [];
	// Bound the work of one cron invocation even when several minute-level slots are due.
	for (let attempt = 0; attempt < 5; attempt++) {
		let taken: QueueItem | undefined;
		let format: ArticleFormat = "article";
		// Claim the time and remove its item in one write, including on a compare-and-set retry.
		const queue = await change(ctx, (value) => {
			taken = undefined;
			if (value.paused) return value;
			const rules = queueSchedule(value);
			const timeZone = queueTimeZone(value);
			const cutoff = time - LATE_MS;
			const latest = lastQueueSlot(rules, time, timeZone);
			if (latest <= value.lastSlot) return value;
			const slots = value.weeklySlots === undefined && !value.items.some((item) => item.scheduledAt != null)
				? (latest >= cutoff ? [latest] : [])
				: queueSlotsBetween(rules, Math.max(value.lastSlot, cutoff - 1), time, Infinity, timeZone);
			const bySlot = new Map(value.items.filter((item) => item.scheduledAt != null).map((item) => [item.scheduledAt, item]));
			const nextAutomatic = value.items.find((item) => item.scheduledAt === undefined);
			const slot = nextAutomatic ? slots[0] : slots.find((candidate) => bySlot.has(candidate));
			taken = slot === undefined ? undefined : bySlot.get(slot) ?? nextAutomatic;
			format = currentWritingFormat(value);
			const lastSlot = slot ?? latest;
			return {
				...value, lastSlot,
				items: value.items.filter((item) => item.id !== taken?.id).map((item) =>
					item.scheduledAt != null && item.scheduledAt <= lastSlot ? { ...item, scheduledAt: null } : item),
				formatCursor: (value.formatCursor ?? 0) + Number(Boolean(taken && !taken.postKey)),
			};
		});
		if (!taken) break;
		started.push(await start(ctx, queue, taken, format));
		if (queue.lastSlot >= lastQueueSlot(queueSchedule(queue), time, queueTimeZone(queue))) break;
	}
	return started.join(". ") || "Nothing queued for this slot";
}
