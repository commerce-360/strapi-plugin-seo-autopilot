import { TZDateMini } from "@date-fns/tz";
import type { WeeklyQueueSlot } from "./queue-schedule-types";

export const MINUTE_MS = 60_000;
export const DAY_MS = 86_400_000;

export function normalizeTimeZone(value: unknown): string {
	if (value === undefined) return "UTC";
	if (typeof value !== "string" || !value || value.length > 100) throw new Error("Invalid schedule time zone");
	try {
		return new Intl.DateTimeFormat("en", { timeZone: value }).resolvedOptions().timeZone;
	} catch {
		throw new Error("Invalid schedule time zone");
	}
}

/** Use a UTC date as a date-only key for a local calendar day. */
export function zonedDay(time: number, timeZone: string): number {
	const date = new TZDateMini(time, timeZone);
	return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

export function zonedSlot(day: number, minute: number, timeZone: string): number {
	if (timeZone === "UTC") return day + minute * MINUTE_MS;
	const date = new Date(day);
	return +new TZDateMini(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), Math.floor(minute / 60), minute % 60, timeZone);
}

/** Convert using each rule's next occurrence. Saving untouched rules retains their original zone. */
export function scheduleInTimeZone(slots: WeeklyQueueSlot[], from: string, to: string, now = Date.now()): WeeklyQueueSlot[] {
	if (!slots.length || from === to) return slots;
	const sourceDay = zonedDay(now, from);
	const weekday = new Date(sourceDay).getUTCDay();
	return slots.map((slot) => {
		const day = sourceDay + ((slot.day - weekday + 7) % 7) * DAY_MS;
		const occurrence = zonedSlot(day, slot.minute, from);
		const date = new TZDateMini(occurrence >= now ? occurrence : zonedSlot(day + 7 * DAY_MS, slot.minute, from), to);
		return { day: date.getDay(), minute: date.getHours() * 60 + date.getMinutes() };
	});
}
