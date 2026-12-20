import type { PluginContext } from "emdash";
import { loadSettings } from "../lib/settings";
import { numbersSchedules } from "./numbers-schedule-utils";

/** Cron tasks, in UTC. Each run does a bounded amount of work and skips itself when nothing is due. */
export const CRON = {
	jobs: "* * * * *",
	ranks: "*/10 * * * *",
	audit: "0 1 * * *",
	sync: "10 1 * * *",
	ga4: "20 1 * * *",
	digest: "0 8 * * *",
	inspect: "*/15 * * * *",
	speed: "*/20 * * * *",
	crawl: "7 * * * *",
	keywords: "30 1 * * *",
	prompts: "5-55/10 * * * *",
	backlinks: "40 1 * * *",
	queue: "* * * * *",
	queueResearch: "7,22,37,52 * * * *",
	publish: "5,35 * * * *",
	outcomes: "30 9 * * *",
};

export type TaskName = keyof typeof CRON;

export async function ensureSchedules(ctx: PluginContext): Promise<void> {
	const existing = new Map((await ctx.cron?.list())?.map((task) => [task.name, task.schedule]));
	const settings = await loadSettings(ctx);
	const schedules = { ...CRON, ...numbersSchedules(settings.numbersHour, settings.numbersFrequency, settings.numbersWeekday) };
	for (const [name, schedule] of Object.entries(schedules)) {
		if (existing.get(name) !== schedule) await ctx.cron?.schedule(name, { schedule });
	}
	if (existing.has("stars")) await ctx.cron?.cancel("stars");
}
