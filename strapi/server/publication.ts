import type { PluginContext } from "emdash";
import type { Site } from "./config";
import { updateKv } from "../../src/lib/store";
type Scheduled = { collection: string; id: string; at: string; revision: string };
type Calendar = Record<string, Scheduled>;
const calendarKey = "strapi:scheduled";
export async function schedulePublication(
	ctx: PluginContext,
	site: Site,
	input: {
		collection: string;
		id: string;
		time: number | null;
		expected: string | null;
	},
) {
	const { collection, id, time, expected } = input;
	if (!site.cron || !Object.hasOwn(site.collections, collection) || !site.collections[collection].publish) {
		throw new Error("This collection does not allow scheduled publishing");
	}
	const version = await ctx.content!.getVersioned!(collection, id);
	if (!version || !(await ctx.content!.getPublicUrl!(collection, id))) throw new Error("No published entry");
	if (time !== null && (!Number.isSafeInteger(time) || time < Date.now())) throw new Error("Choose a future date");
	const key = collection + ":" + id;
	await updateKv<Calendar>(ctx, calendarKey, {}, (current) => {
		if ((current[key]?.at ?? null) !== expected) throw new Error("The scheduled date changed");
		const next = { ...current };
		if (time === null) delete next[key];
		else next[key] = { collection, id, revision: version._rev, at: new Date(time).toISOString() };
		return next;
	});
	return true;
}
export async function duePublications(ctx: PluginContext) {
	const calendar = await ctx.kv.get<Calendar>(calendarKey);
	for (const [key, job] of Object.entries(calendar ?? {})) {
		if (Date.parse(job.at) > Date.now()) continue;
		const current = await ctx.kv.getVersioned<Calendar>(calendarKey);
		if (!current || current.value[key]?.at !== job.at || current.value[key]?.revision !== job.revision) continue;
		const next = { ...current.value };
		delete next[key];
		if (!(await ctx.kv.compareAndSet(calendarKey, current.revision, next)).applied) continue;
		try {
			if (await ctx.content!.getPublicUrl!(job.collection, job.id)) {
				await ctx.content!.publish!(job.collection, job.id, { _rev: job.revision });
			}
		} catch {
			ctx.log.warn("Scheduled update cancelled. Check the draft revision and publishing permission.");
		}
	}
}
