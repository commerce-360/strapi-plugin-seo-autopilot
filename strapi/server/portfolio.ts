import type { Core } from "@strapi/strapi";
import type { PluginContext } from "emdash";
import type { HealthSummary, DailyTotal } from "../../src/types";
import { providerFeed } from "../../src/lib/worker";
import { loadSettings } from "../../src/lib/settings";
import { RULES, topOpportunities } from "../../src/lib/rules";
import { findOpportunities, loadOpportunityData } from "../../src/services/opportunities";
import { runOnPage, healthKey } from "../../src/services/health";
import { numbersLabel } from "../../src/services/numbers-schedule-utils";
import { DAILY_KEY, syncSearchConsole, syncAnalytics, syncWorkerInspections } from "../../src/services/sync";
import { kpis } from "../../src/services/kpis";
import { action } from "../../src/api";
import { inventory } from "./inventory";
import { context, linkProvider, linksFor } from "./context";
import { weeklyReport } from "./weekly";
import { siteFor, type Config, type Site } from "./config";
import { groups, providers } from "../connections";

export async function scopeFor(strapi: Core.Strapi, config: Config, user: unknown) {
	const sites = config.sites;
	const access = config.access ? await config.access(strapi, user) : "all";
	if (access === "all") return { sites, manage: true };
	return {
		manage: false,
		sites: Object.fromEntries(
			Object.entries(sites).filter(([, site]) =>
				access.some((a) => a.documentId === site.websiteId && a.domain === new URL(site.origin).hostname),
			),
		),
	};
}

export async function summary(
	strapi: Core.Strapi,
	config: Config,
	id: string,
	ctx: PluginContext,
	manage: boolean,
) {
	const site = siteFor(config, id);
	const [s, reports, index, audit, worker, links, daily] = await Promise.all([
		loadSettings(ctx),
		site.loadReports?.(strapi, "sync") ?? [],
		inventory(site, strapi),
		ctx.kv.get<HealthSummary>(healthKey("onpage")),
		providerFeed(ctx).loadProviders?.(),
		manage ? linksFor(strapi.db.connection, config, id) : undefined,
		ctx.kv.get<DailyTotal[]>(DAILY_KEY),
	]);
	const search = reports
		.filter((r) => r.availability !== "unavailable" && r.clicks != null && r.impressions != null)
		.map(({ engine, start, end, clicks, impressions, position, ctr }) => ({
			engine,
			start,
			end,
			clicks: clicks!,
			impressions: impressions!,
			position,
			ctr,
		}));
	if (!site.loadReports && daily?.length) {
		const totals = kpis(daily);
		if (totals)
			search.push({
				engine: "Google Search Console",
				start: daily.slice(-28)[0].date,
				end: daily.at(-1)!.date,
				...totals.current,
			});
	}
	const views = worker?.analytics?.daily.slice(-28);
	return {
		id,
		search,
		analytics: views?.length
			? { start: views[0].date, end: views.at(-1)!.date, views: views.reduce((sum, r) => sum + r.views, 0) }
			: null,
		speed: worker?.speed?.vitals.score ?? null,
		indexing: index
			? {
					indexed: index.rows.filter((r) => r.now === "Indexed").length,
					observed: index.rows.filter((r) => r.now !== "Unavailable").length,
					total: index.rows.length,
					lost: index.rows.filter((r) => r.issue === "Lost indexing").length,
					asOf: index.observedAt,
				}
			: null,
		health: audit
			? {
					score: audit.score,
					pages: audit.pages,
					issues: Object.values(audit.counts).reduce((sum, n) => sum + n, 0),
					at: audit.updatedAt,
				}
			: null,
		schedule: site.cron ? numbersLabel(s.numbersFrequency, s.numbersHour, s.numbersWeekday) : "Manual",
		integrations: manage
			? {
					links: links!,
					manual: !!site.manualTreg,
					locked: groups.filter((p) => providers[p].keys.some((k) => Object.hasOwn(site.settings ?? {}, k))),
					direct: {
						treg: !!s.tregToken,
						writing: !!s.llmApiKey && s.llmProvider !== "custom",
						google: !!s.gscServiceAccount,
						speed: !!s.pagespeedKey,
						mail: !!(s.mailflareUrl && s.mailflareKey && s.mailflareFrom && s.mailflareMailboxId),
					},
					analytics: !!(s.analyticsDate || (s.gscServiceAccount && s.ga4PropertyId)),
					search: !!(s.reportDate || (s.gscServiceAccount && s.gscSiteUrl)),
					speed: !!(s.speedWorkerDate || s.pagespeedKey),
					weekly: !!site.adminDigests,
				}
			: null,
	};
}
export type Summary = Awaited<ReturnType<typeof summary>>;
export async function priorities(ctx: PluginContext) {
	const lists = findOpportunities(await loadOpportunityData(ctx));
	return topOpportunities(lists, null, 30).map(({ rule, subject, detail, gain, path }) => ({
		title: RULES[rule].title,
		subject,
		detail,
		gain,
		path,
	}));
}
export type Priority = Awaited<ReturnType<typeof priorities>>[number];

export async function report(
	strapi: Core.Strapi,
	config: Config,
	id: string,
	ctx: PluginContext,
	section: unknown,
	manage: boolean,
) {
	const site = siteFor(config, id);
	if (section === "overview") return summary(strapi, config, id, ctx, manage);
	if (section === "opportunities") return priorities(ctx);
	if (section === "weekly") {
		if (!site.adminDigests) return null;
		const { week, text, generatedAt, sent } = await weeklyReport(strapi, site, ctx, new Date(), manage);
		return { week, text, generatedAt, declining: sent.decays.length, unindexed: sent.unindexed.length };
	}
	throw new Error("Choose a report");
}

type Job = {
	ids: string[];
	operation: string;
	source?: string | null;
	provider?: string;
	hour?: number;
	frequency?: string;
	weekday?: number;
};
export async function batch(
	strapi: Core.Strapi,
	config: Config,
	job: Job,
	cron?: (id: string) => object | undefined,
) {
	const { ids, operation, source, provider, hour, frequency, weekday } = job;
	if (
		!Array.isArray(ids) ||
		!ids.length ||
		ids.length > 100 ||
		new Set(ids).size !== ids.length ||
		ids.some((id) => typeof id !== "string" || !Object.hasOwn(config.sites, id))
	)
		throw new Error("Invalid selection");
	const sites = ids.map((id) => siteFor(config, id));
	if (operation === "connect") {
		const group = groups.find((p) => provider === p);
		if (!group || (source !== null && (typeof source !== "string" || !Object.hasOwn(config.sites, source))))
			throw new Error("Invalid provider");
		await linkProvider(strapi.db.connection, config, ids, group, source);
		return ids.map((id) => ({ id, ok: true, message: source ? "Linked to " + source : "Using site settings" }));
	}
	if (
		!["audit", "refresh", "schedule"].includes(operation) ||
		sites.some((site) => operation !== "audit" && (!site.network || site.auditOnly))
	)
		throw new Error("Unsupported operation");
	if (
		operation === "schedule" &&
		(!["daily", "weekly"].includes(String(frequency)) ||
			typeof frequency !== "string" ||
			typeof hour !== "number" ||
			!Number.isInteger(hour) ||
			hour < 0 ||
			hour > 23 ||
			typeof weekday !== "number" ||
			!Number.isInteger(weekday) ||
			weekday < 0 ||
			weekday > 6 ||
			sites.some(
				(s) =>
					!s.cron ||
					["numbersHour", "numbersFrequency", "numbersWeekday"].some((k) => Object.hasOwn(s.settings ?? {}, k)),
			))
	)
		throw new Error("Invalid schedule");
	const results = [];
	for (const id of ids) {
		try {
			const ctx = context(strapi, config, id, cron?.(id), true);
			let message;
			if (operation === "schedule") {
				if (!ctx.cron) throw new Error("Scheduler unavailable");
				const saved = await action(ctx, {
					action_id: "save_settings",
					values: { numbersFrequency: frequency, numbersWeekday: weekday, numbersHour: hour },
				});
				if (saved.type === "error") throw new Error("Schedule not saved");
				message = numbersLabel(frequency, hour, weekday);
			} else if (operation === "refresh") {
				message = [
					await syncSearchConsole(ctx),
					await syncAnalytics(ctx),
					await syncWorkerInspections(ctx, true),
				].join(" · ");
			} else {
				message = await runOnPage(ctx, true);
			}
			results.push({ id, ok: true, message });
		} catch {
			results.push({ id, ok: false, message: "Could not finish. Check this website and retry." });
		}
	}
	return results;
}
