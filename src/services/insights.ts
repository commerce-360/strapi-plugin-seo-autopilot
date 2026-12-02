/** Domain overview and competitor data. Fetched on demand (billed) and cached in KV. */
import type { PluginContext } from "emdash";
import { MAX_COMPETITORS } from "../lib/format";
import { loadSettings, normalizeDomain } from "../lib/settings";
import { now } from "../lib/store";
import type { Competitor, Overview } from "../types";
import { commonKeywords, contentGap, rankHistory } from "./dataforseo";

export const OVERVIEW_KEY = "insights:overview";
export const COMPETITORS_KEY = "insights:competitors";
export { MAX_COMPETITORS };

export async function refreshOverview(ctx: PluginContext): Promise<void> {
	const s = await loadSettings(ctx);
	if (!s.targetDomain) throw new Error("Set the site URL in the CMS settings");
	const overview: Overview = { domain: s.targetDomain, updatedAt: now(), history: await rankHistory(ctx, s, s.targetDomain) };
	await ctx.kv.set(OVERVIEW_KEY, overview);
}

export const listCompetitors = async (ctx: PluginContext) =>
	(await ctx.kv.get<Competitor[]>(COMPETITORS_KEY)) ?? [];

/** Add a competitor, or refresh it if already listed. */
export async function saveCompetitor(ctx: PluginContext, input: string): Promise<string> {
	const domain = normalizeDomain(input);
	if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain)) throw new Error("Enter a domain such as example.com");
	const s = await loadSettings(ctx);
	if (domain === s.targetDomain) throw new Error("That is your own domain");
	const list = await listCompetitors(ctx);
	const index = list.findIndex((c) => c.domain === domain);
	if (index < 0 && list.length >= MAX_COMPETITORS) {
		throw new Error(`Remove a competitor first (maximum ${MAX_COMPETITORS})`);
	}
	const [history, common, gap] = await Promise.all([
		rankHistory(ctx, s, domain),
		commonKeywords(ctx, s, domain, 30),
		contentGap(ctx, s, domain, 50),
	]);
	const competitor: Competitor = {
		domain,
		updatedAt: now(),
		history,
		commonCount: common.total,
		common: common.keywords,
		gapCount: gap.total,
		gap: gap.keywords,
	};
	await ctx.kv.set(COMPETITORS_KEY, index < 0 ? [...list, competitor] : list.with(index, competitor));
	return domain;
}

export async function removeCompetitor(ctx: PluginContext, domain: string): Promise<void> {
	await ctx.kv.set(COMPETITORS_KEY, (await listCompetitors(ctx)).filter((c) => c.domain !== domain));
}
