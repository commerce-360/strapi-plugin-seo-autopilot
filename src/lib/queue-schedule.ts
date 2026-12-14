import type { ContentQueue } from "../types";
import type { WeeklyQueueSlot } from "./queue-schedule-types";
import { DAY_MS, MINUTE_MS, zonedDay, zonedSlot } from "./queue-time-zone";

export { DAY_MS, MINUTE_MS } from "./queue-time-zone";
const WEEK_MS = 7 * DAY_MS;

export const queueSchedule = (queue: ContentQueue): WeeklyQueueSlot[] =>
	queue.weeklySlots ?? queue.days.map((day) => ({ day, minute: queue.hour * 60 }));

export const queueTimeZone = (queue: ContentQueue) => queue.scheduleTimeZone ?? "UTC";

export function normalizeQueueSchedule(slots: unknown): WeeklyQueueSlot[] {
	if (!Array.isArray(slots)) throw new Error("Invalid weekly schedule");
	const unique = new Map<number, WeeklyQueueSlot>();
	for (const slot of slots) {
		const { day, minute } = slot ?? {};
		if (!Number.isInteger(day) || day < 0 || day > 6 || !Number.isInteger(minute) || minute < 0 || minute >= 1440) {
			throw new Error("Choose a valid weekday and time for each slot");
		}
		unique.set(day * 1440 + minute, { day, minute });
	}
	return [...unique.values()].sort((a, b) => a.day - b.day || a.minute - b.minute);
}

export function slotsForDay(slots: WeeklyQueueSlot[], day: number, timeZone = "UTC"): number[] {
	if (!slots.length) return [];
	const end = day + DAY_MS;
	const firstDay = timeZone === "UTC" ? day : zonedDay(day, timeZone);
	const lastDay = timeZone === "UTC" ? day : zonedDay(end - 1, timeZone);
	const result = new Set<number>();
	for (let localDay = firstDay; localDay <= lastDay; localDay += DAY_MS) {
		const weekday = new Date(localDay).getUTCDay();
		for (const slot of slots) {
			if (slot.day !== weekday) continue;
			const time = zonedSlot(localDay, slot.minute, timeZone);
			if (time >= day && time < end) result.add(time);
		}
	}
	return [...result].sort((a, b) => a - b);
}

export function isQueueSlot(slots: WeeklyQueueSlot[], time: number, timeZone = "UTC"): boolean {
	if (!Number.isSafeInteger(time) || time % MINUTE_MS !== 0) return false;
	return slotsForDay(slots, Math.floor(time / DAY_MS) * DAY_MS, timeZone).includes(time);
}

export function queueSlotsBetween(slots: WeeklyQueueSlot[], after: number, through: number, limit = Infinity, timeZone = "UTC"): number[] {
	if (!slots.length || through <= after || limit <= 0) return [];
	const result: number[] = [];
	for (let day = Math.floor(after / DAY_MS) * DAY_MS; day <= through; day += DAY_MS) {
		for (const slot of slotsForDay(slots, day, timeZone)) {
			if (slot <= after || slot > through) continue;
			result.push(slot);
			if (result.length === limit) return result;
		}
	}
	return result;
}

export function lastQueueSlot(slots: WeeklyQueueSlot[], now = Date.now(), timeZone = "UTC"): number {
	if (timeZone !== "UTC") return queueSlotsBetween(slots, now - WEEK_MS - DAY_MS, now, Infinity, timeZone).at(-1) ?? 0;
	const day = Math.floor(now / DAY_MS) * DAY_MS;
	const weekday = new Date(day).getUTCDay();
	let latest = 0;
	for (const slot of slots) {
		const elapsedDays = (weekday - slot.day + 7) % 7;
		const thisWeek = day - elapsedDays * DAY_MS + slot.minute * MINUTE_MS;
		latest = Math.max(latest, thisWeek <= now ? thisWeek : thisWeek - WEEK_MS);
	}
	return latest;
}

export function queueSlotPlan(queue: ContentQueue, now = Date.now()) {
	const rules = queueSchedule(queue);
	const timeZone = queueTimeZone(queue);
	const assignments: Record<string, number> = {};
	const reserved = new Set<number>();
	const automatic = queue.items.filter((item) => item.scheduledAt === undefined);
	for (const item of queue.items) {
		const time = item.scheduledAt;
		if (time != null && time > queue.lastSlot && isQueueSlot(rules, time, timeZone)) {
			assignments[item.id] = time;
			reserved.add(time);
		}
	}
	const count = Math.max(1, automatic.length + reserved.size);
	const next = queue.paused ? [] : queueSlotsBetween(rules, now, now + count * WEEK_MS + DAY_MS, count, timeZone);
	const open = next.filter((time) => !reserved.has(time));
	automatic.forEach((item, index) => {
		if (open[index] !== undefined) assignments[item.id] = open[index]!;
	});
	return { assignments, slots: next };
}
