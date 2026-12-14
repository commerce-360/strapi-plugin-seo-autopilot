import type { PluginContext } from "emdash";

/** Cron tasks, in UTC. Each run does a bounded amount of work and skips itself when nothing is due. */
export const CRON = {
	jobs: "* * * * *",
	ranks: "*/10 * * * *",
	audit: "0 5 * * *",
	sync: "0 6 * * *",
	ga4: "30 6 * * *",
	digest: "0 8 * * *",
	inspect: "*/15 * * * *",
	speed: "*/20 * * * *",
	crawl: "7 * * * *",
	keywords: "30 7 * * *",
	prompts: "5-55/10 * * * *",
	backlinks: "45 7 * * *",
	queue: "* * * * *",
	queueResearch: "7,22,37,52 * * * *",
	publish: "5,35 * * * *",
	outcomes: "30 9 * * *",
};

export type TaskName = keyof typeof CRON;

export async function ensureSchedules(ctx: PluginContext): Promise<void> {
	const existing = new Map((await ctx.cron?.list())?.map((task) => [task.name, task.schedule]));
	for (const [name, schedule] of Object.entries(CRON)) {
		if (existing.get(name) !== schedule) await ctx.cron?.schedule(name, { schedule });
	}
}
