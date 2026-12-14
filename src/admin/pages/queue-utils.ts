import type { Views } from "../../views";
import { queueSchedule } from "../../lib/queue-schedule";

/** Formats a queue time in the reader's own time zone. */
export const formatQueueTime = (time: number | string) =>
	new Date(time).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

export function expectedQueueTime(data: Views["queue"] | undefined, id: string): string {
	if (!data) return "—";
	if (data.queue.paused) return "Schedule paused";
	if (!queueSchedule(data.queue).length) return "No schedule";
	const slot = data.assignments[id];
	return slot === undefined ? "Unscheduled" : formatQueueTime(slot);
}
