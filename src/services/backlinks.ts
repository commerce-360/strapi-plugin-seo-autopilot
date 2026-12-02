/** Backlink data behind the Settings toggle. Each section is a billed call, cached for a month. */
import type { PluginContext } from "emdash";
import { errorMessage, RateLimitError } from "../lib/http";
import { loadSettings } from "../lib/settings";
import { now } from "../lib/store";
import type { Backlinks, Settings } from "../types";
import {
	backlinkAnchors,
	backlinkHistory,
	backlinkList,
	backlinkSummary,
	hasDataForSeo,
	linkIntersect,
	referringDomains,
} from "./dataforseo";
import { listCompetitors } from "./insights";

const BACKLINKS_KEY = "backlinks";
const MONTH = 30 * 86_400_000;

export async function readBacklinks(ctx: PluginContext, s: Settings): Promise<Backlinks | null> {
	const cached = await ctx.kv.get<Backlinks>(BACKLINKS_KEY);
	return cached?.domain === s.targetDomain ? cached : null;
}

export async function refreshBacklinks(ctx: PluginContext): Promise<string> {
	const s = await loadSettings(ctx);
	if (!s.backlinks) throw new Error("Turn on backlinks in Settings");
	if (!hasDataForSeo(s)) throw new Error("Add DataForSEO credentials in Settings");
	if (!s.targetDomain) throw new Error("Set the site URL in the CMS settings");
	const [previous, competitors] = await Promise.all([readBacklinks(ctx, s), listCompetitors(ctx)]);
	const unavailable: Record<string, string> = {};
	let worked = 0;
	/** A connection may not offer every endpoint, so a failed section keeps what it had. */
	const section = async <T>(name: string, run: () => Promise<T>, fallback: T): Promise<T> => {
		try {
			const result = await run();
			worked++;
			return result;
		} catch (error) {
			if (error instanceof RateLimitError) throw error;
			unavailable[name] = errorMessage(error).slice(0, 200);
			return fallback;
		}
	};
	const linkList = async (list: "top" | "recent") => (await backlinkList(ctx, s, list)).map(({ status: _, ...link }) => link);
	const [summary, domains, links, recent, broken, anchors, monthly, intersect] = await Promise.all([
		section(
			"summary",
			async () => {
				const r = await backlinkSummary(ctx, s);
				return r && { rank: r.rank ?? 0, backlinks: r.backlinks ?? 0, referringDomains: r.referring_domains ?? 0, broken: r.broken_backlinks ?? 0 };
			},
			previous?.summary ?? null,
		),
		section("domains", () => referringDomains(ctx, s), previous?.domains ?? []),
		section("links", () => linkList("top"), previous?.links ?? []),
		section("recent", () => linkList("recent"), previous?.recent ?? []),
		section("broken", async () => (await backlinkList(ctx, s, "broken")).map(({ from, to, status }) => ({ from, to, status })), previous?.broken ?? []),
		section("anchors", () => backlinkAnchors(ctx, s), previous?.anchors ?? []),
		section("monthly", () => backlinkHistory(ctx, s), previous?.monthly ?? []),
		// Needs two competitors to intersect.
		competitors.length > 1
			? section("intersect", () => linkIntersect(ctx, s, competitors.map((c) => c.domain)), previous?.intersect ?? [])
			: Promise.resolve([]),
	]);
	if (!worked) throw new Error(Object.values(unavailable)[0] ?? "No backlink data could be read");
	const next: Backlinks = { domain: s.targetDomain, updatedAt: now(), summary, domains, links, recent, broken, anchors, monthly, intersect, unavailable };
	await ctx.kv.set(BACKLINKS_KEY, next);
	const failed = Object.keys(unavailable).length;
	return `Backlinks updated${failed ? `, ${failed} section(s) unavailable` : ""}`;
}

/** The monthly run, only after a first refresh by a person. */
export async function backlinkStep(ctx: PluginContext): Promise<string> {
	const s = await loadSettings(ctx);
	if (!s.backlinks) return "Backlinks are off";
	const last = await readBacklinks(ctx, s);
	if (!last) return "Refresh once on the Backlinks page to start monthly updates";
	if (Date.now() - Date.parse(last.updatedAt) < MONTH) return "No backlink refresh due";
	return refreshBacklinks(ctx);
}
