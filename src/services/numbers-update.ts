/** Runs the same jobs the numbers schedule runs, when a person asks for them now. */
import type { PluginContext } from "emdash";
import { NUMBER_TASKS } from "./numbers-schedule-utils";
import { runTask, statusKey, type TaskStatus } from "./scheduler";

export async function runNumbersUpdate(ctx: PluginContext): Promise<string> {
	const notes: string[] = [];
	for (const task of NUMBER_TASKS) {
		await runTask(ctx, task);
		const status = await ctx.kv.get<TaskStatus>(statusKey(task));
		notes.push(status?.message || task);
	}
	return notes.join(" ");
}

export async function nextNumbersRun(ctx: PluginContext): Promise<string | null> {
	const tasks = (await ctx.cron?.list()) ?? [];
	const next = tasks
		.filter((task) => (NUMBER_TASKS as readonly string[]).includes(task.name) && task.nextRunAt)
		.map((task) => task.nextRunAt)
		.sort()[0];
	return next ?? null;
}
