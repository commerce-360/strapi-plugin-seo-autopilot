import { DAY_MS } from "../../lib/queue-schedule";
import type { PublishedCalendarPost, WeeklyQueueSlot } from "../../lib/queue-schedule-types";

export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const utcDay = (time: number) => Math.floor(time / DAY_MS) * DAY_MS;

export const monthLabel = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
export const dayLabel = new Intl.DateTimeFormat("en-US", { dateStyle: "full", timeZone: "UTC" });
export const clockLabel = new Intl.DateTimeFormat("en-US", { hour: "2-digit", minute: "2-digit", hour12: true, timeZone: "UTC" });

export const monthStart = (time: number, offset = 0) => {
	const date = new Date(time);
	return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset, 1);
};

export function calendarWeeks(month: number) {
	const start = month - new Date(month).getUTCDay() * DAY_MS;
	const count = Math.ceil((monthStart(month, 1) - start) / (DAY_MS * 7));
	return Array.from({ length: count }, (_, week) =>
		Array.from({ length: 7 }, (_, day) => start + (week * 7 + day) * DAY_MS));
}

export function publishedByDay(posts: PublishedCalendarPost[], now: number) {
	const days = new Map<number, PublishedCalendarPost[]>();
	for (const post of posts) {
		const time = Date.parse(post.publishedAt);
		if (!Number.isFinite(time) || time > now) continue;
		const day = utcDay(time);
		const entries = days.get(day);
		if (entries) entries.push(post);
		else days.set(day, [post]);
	}
	return days;
}

export function scheduledUpdatesByDay(posts: PublishedCalendarPost[]) {
	const days = new Map<number, PublishedCalendarPost[]>();
	for (const post of posts) {
		const time = Date.parse(post.scheduledAt ?? "");
		if (!Number.isFinite(time)) continue;
		const day = utcDay(time);
		const entries = days.get(day);
		if (entries) entries.push(post);
		else days.set(day, [post]);
	}
	return days;
}

export function closestCalendarSlot(slots: number[], currentTime: number | undefined): number | undefined {
	if (currentTime === undefined) return slots[0];
	const timeOfDay = currentTime % DAY_MS;
	return slots.reduce<number | undefined>((best, time) =>
		best === undefined || Math.abs(time % DAY_MS - timeOfDay) < Math.abs(best % DAY_MS - timeOfDay) ? time : best,
	undefined);
}

export function scheduleRows(slots: WeeklyQueueSlot[]) {
	const times = [...new Set(slots.map((slot) => slot.minute))].sort((a, b) => a - b);
	return times.map((minute) => ({
		id: String(minute),
		minute,
		days: slots.filter((slot) => slot.minute === minute).map((slot) => slot.day),
	}));
}

export const clockHour = (minute: number) => Math.floor(minute / 60) % 12 || 12;
export const clockPeriod = (minute: number) => minute >= 720 ? "PM" : "AM";
export const toMinute = (hour: number, minute: number, period: string) =>
	(hour % 12) * 60 + minute + (period === "PM" ? 720 : 0);
