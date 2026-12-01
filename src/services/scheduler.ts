/** Runs one named task and records how it went, so the admin pages can show it. */
import type { PluginContext } from "emdash";
import { errorMessage } from "../lib/http";
import { now } from "../lib/store";
import { runDigest } from "./digest";
import { crawlStep, inspectStep, runOnPage, speedStep } from "./health";
import { runNextStep } from "./jobs";
import { checkRanks } from "./ranks";
import type { TaskName } from "./schedules";
import { syncAnalytics, syncSearchConsole } from "./sync";

export interface TaskStatus {
	at: string;
	ok: boolean;
	message: string;
}

const TASKS: Record<TaskName, (ctx: PluginContext) => Promise<string>> = {
	jobs: runNextStep,
	ranks: (ctx) => checkRanks(ctx),
	audit: runOnPage,
	sync: syncSearchConsole,
	ga4: syncAnalytics,
	digest: (ctx) => runDigest(ctx),
	inspect: (ctx) => inspectStep(ctx),
	speed: (ctx) => speedStep(ctx),
	crawl: (ctx) => crawlStep(ctx),
};

export const statusKey = (name: TaskName) => `task:${name}`;

export async function runTask(ctx: PluginContext, name: string): Promise<void> {
	if (!Object.hasOwn(TASKS, name)) return;
	const task = name as TaskName;
	try {
		const message = await TASKS[task](ctx);
		// The two frequent tasks would write a row every few minutes for nothing.
		if (task !== "jobs") await ctx.kv.set(statusKey(task), { at: now(), ok: true, message } satisfies TaskStatus);
	} catch (error) {
		ctx.log.warn("SEO task failed", { task, error: errorMessage(error) });
		await ctx.kv.set(statusKey(task), { at: now(), ok: false, message: errorMessage(error).slice(0, 300) } satisfies TaskStatus);
	}
}
