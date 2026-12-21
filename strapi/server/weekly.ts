import type { Core } from "@strapi/strapi";
import type { PluginContext } from "emdash";
import { digestText } from "../../src/services/digest";
import { loadOpportunityData } from "../../src/services/opportunities";
import { number, percent, position } from "../../src/lib/format";
import { collection } from "./store";
import type { Site } from "./config";
import { providerFeed } from "../../src/lib/worker";

const snapshotKey = "strapi:weekly";
type Digest = ReturnType<typeof digestText> & { week: string; generatedAt: string };

export function weekStart(at: Date) {
	// The reporting week opens on Monday at 08:00 UTC.
	const day = new Date(at.getTime() - 8 * 3600000);
	day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
	return day.toISOString().slice(0, 10);
}

export async function weeklyReport(
	strapi: Core.Strapi,
	site: Site,
	ctx: PluginContext,
	at = new Date(),
	persist = true,
) {
	const week = weekStart(at);
	const previous = await ctx.kv.get<Digest>(snapshotKey);
	if (previous?.week === week) return previous;
	const [data, reports, worker] = await Promise.all([
		loadOpportunityData(ctx),
		site.loadReports!(strapi, "sync"),
		providerFeed(ctx).loadProviders?.(),
	]);
	const domain = new URL(site.origin).hostname;
	const summaries: string[] = [];
	for (const r of reports) {
		if (r.availability === "unavailable" || r.clicks === null || r.impressions === null) continue;
		// These are property totals. Summing query/page rows would undercount.
		const metrics = [number(r.clicks) + " clicks", number(r.impressions) + " impressions"];
		if (r.ctr !== null) metrics.push(percent(r.ctr) + " CTR");
		if (r.position !== null) metrics.push("Average position " + position(r.position));
		summaries.push(r.engine + " · " + r.start + " – " + r.end, metrics.join(" · "));
	}
	if (worker?.analytics?.daily.length) {
		const days = worker.analytics.daily.slice(-28);
		summaries.push(
			"GA4 · " + days[0]!.date + " – " + days.at(-1)!.date,
			number(days.reduce((sum, d) => sum + d.views, 0)) + " page views",
		);
	}
	if (worker?.speed) {
		const { vitals, observedAt } = worker.speed;
		const metrics = [];
		if (vitals.score !== null) metrics.push("Score " + vitals.score + "/100");
		if (vitals.lcp !== null) metrics.push("LCP " + number(Math.round(vitals.lcp)) + " ms");
		if (vitals.cls !== null) metrics.push("CLS " + vitals.cls.toFixed(3));
		if (metrics.length) summaries.push("Mobile performance · " + observedAt.slice(0, 10), metrics.join(" · "));
	}
	const result: Digest = {
		...digestText(domain, null, data, previous?.sent ?? null, summaries),
		week,
		generatedAt: at.toISOString(),
	};
	if (persist) await ctx.kv.set(snapshotKey, result);
	return result;
}

export function subscribers(strapi: Core.Strapi, id: string) {
	return collection(strapi.db.connection, id, "weekly-subscribers");
}

// The admin route supplies the authenticated user's ID. Never accept a recipient from a request.
export async function subscribe(strapi: Core.Strapi, id: string, adminId: number, enabled: boolean) {
	if (!Number.isSafeInteger(adminId) || adminId <= 0) throw new Error("Sign in to manage weekly reports.");
	const db = subscribers(strapi, id);
	if (enabled) {
		await db.compareAndSet(String(adminId), null, { joined: new Date().toISOString() });
	} else {
		await db.delete(String(adminId));
	}
}

export async function deliverWeekly(
	strapi: Core.Strapi,
	id: string,
	site: Site,
	ctx: PluginContext,
	at = new Date(),
) {
	if (
		at.getUTCDay() !== 1 ||
		at.getUTCHours() !== 8 ||
		!site.adminDigests ||
		!site.network ||
		!site.cron ||
		site.auditOnly
	)
		return;
	const report = await weeklyReport(strapi, site, ctx, at);
	const db = subscribers(strapi, id);
	const { items } = await db.query({ limit: Number.MAX_SAFE_INTEGER });
	for (const row of items) {
		try {
			const user = await strapi.db.query("admin::user").findOne({
				where: { id: Number(row.id), isActive: true },
				select: ["id", "email", "isActive"],
				populate: ["roles"],
			});
			const allowed =
				user &&
				(await strapi.service("admin::permission").engine.generateUserAbility(user)).can(
					"plugin::seo-autopilot.manage",
				);
			if (!allowed || !user.isActive || !user.email) {
				await db.delete(row.id);
				continue;
			}
			const item = await db.getVersioned(row.id);
			if (!item || item.value.week === report.week || item.value.joined > report.generatedAt) continue;
			// Claim once before delivery, including on timeouts where acceptance is unknown.
			const claimed = await db.compareAndSet(row.id, item.revision, { ...item.value, week: report.week });
			if (!claimed.applied) continue;
			await strapi
				.plugin("email")
				.service("email")
				.send({
					to: user.email,
					subject: "Weekly SEO digest · " + new URL(site.origin).hostname,
					text: report.text,
				});
		} catch {
			strapi.log.warn(
				"[seo-autopilot/" + id + "] Weekly email could not be confirmed. Report remains available in Settings.",
			);
		}
	}
}
