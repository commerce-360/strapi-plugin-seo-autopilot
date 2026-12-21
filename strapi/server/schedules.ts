import type { Core } from "@strapi/strapi";
import type { Config } from "./config";
import { duePublications } from "./publication";
import { CRON, ensureSchedules } from "../../src/services/schedules";
import { runTask } from "../../src/services/scheduler";
import { context } from "./context";
import { deliverWeekly } from "./weekly";
import { collection } from "./store";

// Skip provider-specific jobs entirely, including any changes to pending crawl state.
const researchTasks = new Set(["ranks", "crawl", "keywords", "prompts", "backlinks", "queueResearch"]);

export function scheduler(strapi: Core.Strapi, config: Config) {
	const rules = new Map<string, string>();
	const prefix = (site: string) => "seo-autopilot:" + site + ":";
	function cancel(name: string) {
		if (rules.delete(name)) strapi.cron.remove(name);
	}
	function forSite(id: string) {
		if (!config.sites[id].cron) return;
		return {
			list: async () =>
				[...rules.entries()]
					.filter(([name]) => name.startsWith(prefix(id)))
					.map(([key, schedule]) => ({
						schedule,
						name: key.slice(prefix(id).length),
						nextRunAt: strapi.cron.jobs
							.find((j) => j.name === key)
							?.job.nextInvocation()
							?.toISOString(),
					})),
			cancel: async (name: string) => cancel(prefix(id) + name),
			schedule: async (name: string, { schedule }: { schedule: string }) => {
				if (!Object.hasOwn(CRON, name)) throw new Error("Unknown scheduled task");
				const key = prefix(id) + name;
				if (rules.get(key) === schedule) return;
				cancel(key);
				const task = async () => {
					// Stagger domains within a minute on shared installations.
					if (config.discover)
						await new Promise((resolve) =>
							setTimeout(resolve, (Object.keys(config.sites).indexOf(id) % 30) * 1400),
						);
					if (!config.sites[id]?.cron) return;
					if (config.sites[id]?.manualTreg && researchTasks.has(name)) return;
					const leases = collection(strapi.db.connection, id, "leases");
					const old = await leases.getVersioned(name);
					const minute = Math.floor(Date.now() / 60000);
					if (
						old?.value >= minute ||
						!(await leases.compareAndSet(name, old?.revision ?? null, minute)).applied
					)
						return;
					const ctx = context(strapi, config, id, forSite(id), true);
					if (name === "digest" && config.sites[id]?.adminDigests) {
						try {
							await deliverWeekly(strapi, id, config.sites[id]!, ctx);
						} catch {
							strapi.log.warn("[seo-autopilot/" + id + "] Weekly report unavailable.");
						}
					}
					if (name === "jobs") await duePublications(ctx);
					await runTask(ctx, name);
				};
				strapi.cron.add({ [key]: { task, options: { rule: schedule, tz: "UTC" } } });
				rules.set(key, schedule);
			},
		};
	}
	return {
		forSite,
		async start() {
			for (const key of [...rules.keys()]) if (!config.sites[key.split(":")[1]]?.cron) cancel(key);
			for (const [id, site] of Object.entries(config.sites)) {
				if (site.cron && !rules.has(prefix(id) + "jobs"))
					await ensureSchedules(context(strapi, config, id, forSite(id)));
			}
		},
		stop() {
			for (const key of rules.keys()) cancel(key);
		},
	};
}
