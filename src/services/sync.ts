/** Daily Search Console and GA4 snapshots. One document per page and per query, so storage stays bounded. */
import type { ReportMetric, ReportSummary } from "../../strapi/server/config";
import type { Snapshot } from "../../strapi/server/inventory";
import type { PluginContext } from "emdash";
import { clickChange, pagePath, trafficStatus } from "../lib/format";
import { countBands } from "../lib/keywords";
import { loadSettings } from "../lib/settings";
import { hashId, now, queryAll, replaceRows, store } from "../lib/store";
import type { DailyTotal, PageSnapshot, QuerySnapshot, QueryStats } from "../types";
import { saveHistory } from "./history";
import {
	daysAgo,
	ga4Enabled,
	ga4LandingPages,
	ga4PageViews,
	googleToken,
	gscEnabled,
	searchAnalytics,
	type SearchRow,
} from "./google";

export const DAILY_KEY = "gsc:daily";
export const GSC_KEY = "gsc:synced";
export const VIEWS_KEY = "ga4:views";

const MAX_PAGES = 2000; // up to 1,000 pages in each reporting window
const MAX_QUERIES = 1000;
const QUERIES_PER_PAGE = 50;
/** A query is cannibalized when a second page takes this share of its impressions. */
const SHARE = 0.2;
const MIN_IMPRESSIONS = 10;

export const pageId = (url: string) => hashId(pagePath(url));

const byTraffic = (a: { clicks: number; impressions: number }, b: { clicks: number; impressions: number }) =>
	b.clicks - a.clicks || b.impressions - a.impressions;

interface Totals {
	clicks: number;
	impressions: number;
	/** Impression-weighted position, summed. */
	weighted: number;
}

function add(map: Map<string, Totals>, key: string, row: SearchRow): void {
	const total = map.get(key) ?? { clicks: 0, impressions: 0, weighted: 0 };
	total.clicks += row.clicks;
	total.impressions += row.impressions;
	total.weighted += row.position * row.impressions;
	map.set(key, total);
}

const stats = (t: Totals) => ({
	clicks: t.clicks,
	impressions: t.impressions,
	position: t.impressions ? t.weighted / t.impressions : 0,
});

/** Build both snapshots from raw rows. Pure, so it can be checked without Google. */
export function snapshots(
	current: SearchRow[],
	previous: SearchRow[],
	pairs: SearchRow[],
	updatedAt: string,
	{ older = [] as SearchRow[], previousQueries = [] as SearchRow[] } = {},
) {
	// Several URLs (fragments, trailing slashes) can share one path.
	const totals = new Map<string, Totals>();
	const before = new Map<string, Totals>();
	const urls = new Map<string, string>();
	for (const row of current) {
		const path = pagePath(row.keys[0]!);
		add(totals, path, row);
		if (!urls.has(path)) urls.set(path, row.keys[0]!.split("#")[0]!);
	}
	for (const row of previous) {
		const path = pagePath(row.keys[0]!);
		add(before, path, row);
		if (!urls.has(path)) urls.set(path, row.keys[0]!.split("#")[0]!);
	}

	const sixMonths = new Map<string, Totals>();
	for (const row of older) {
		const path = pagePath(row.keys[0]!);
		add(sixMonths, path, row);
		if (!urls.has(path)) urls.set(path, row.keys[0]!.split("#")[0]!);
	}
	const earlier = new Map(previousQueries.map((row) => [row.keys[0]!, row]));

	const perPage = new Map<string, Map<string, Totals>>();
	const perQuery = new Map<string, Map<string, Totals>>();
	for (const row of pairs) {
		const path = pagePath(row.keys[0]!);
		const query = row.keys[1]!;
		const queries = perPage.get(path) ?? new Map<string, Totals>();
		add(queries, query, row);
		perPage.set(path, queries);
		const paths = perQuery.get(query) ?? new Map<string, Totals>();
		add(paths, path, row);
		perQuery.set(query, paths);
	}

	const empty: Totals = { clicks: 0, impressions: 0, weighted: 0 };
	const pages: PageSnapshot[] = [...urls.keys()]
		.map((path) => {
			const now = stats(totals.get(path) ?? empty);
			const prior = before.get(path) ?? empty;
			const queries: QueryStats[] = [...(perPage.get(path) ?? [])]
				.map(([query, t]) => ({ query, ...stats(t) }))
				.sort(byTraffic)
				.slice(0, QUERIES_PER_PAGE);
			return {
				path,
				url: urls.get(path)!,
				...now,
				ctr: now.impressions ? now.clicks / now.impressions : 0,
				prevClicks: prior.clicks,
				prevImpressions: prior.impressions,
				oldClicks: sixMonths.get(path)?.clicks ?? 0,
				change: clickChange(now.clicks, prior.clicks),
				status: trafficStatus(now.clicks, prior.clicks),
				topQuery: queries[0]?.query ?? "",
				queries,
				updatedAt,
			};
		})
		// Pages that lost all traffic still matter, so earlier clicks count in the cut.
		.sort(
			(a, b) =>
				b.clicks + b.prevClicks + b.oldClicks - (a.clicks + a.prevClicks + a.oldClicks) ||
				b.impressions - a.impressions,
		)
		.slice(0, MAX_PAGES);

	const all: QuerySnapshot[] = [...perQuery]
		.map(([query, paths]) => {
			const list = [...paths].map(([path, t]) => ({ path, ...stats(t) })).sort(byTraffic);
			const sum = list.reduce(
				(t, p) => ({
					clicks: t.clicks + p.clicks,
					impressions: t.impressions + p.impressions,
					weighted: t.weighted + p.position * p.impressions,
				}),
				{ ...empty },
			);
			const competing = list
				.slice(1)
				.filter((p) => p.impressions >= MIN_IMPRESSIONS && p.impressions >= sum.impressions * SHARE)
				.map((p) => p.path);
			return {
				query,
				...stats(sum),
				ctr: sum.impressions ? sum.clicks / sum.impressions : 0,
				bestPath: list[0]!.path,
				competing,
				prevClicks: earlier.get(query)?.clicks ?? 0,
				prevPosition: earlier.get(query)?.position ?? 0,
				updatedAt,
			};
		})
		.sort(byTraffic);
	// Counted over every query, not only the ones kept.
	return {
		pages,
		queries: all.slice(0, MAX_QUERIES),
		bands: countBands(all.map((q) => q.position)),
		total: all.length,
	};
}

export async function syncSearchConsole(ctx: PluginContext): Promise<string> {
	const s = await loadSettings(ctx);
	if (!gscEnabled(s)) return syncWorker(ctx, s.gscSiteUrl);
	const token = await googleToken(ctx, s);
	// Google's data lags by about three days.
	const window = { startDate: daysAgo(30), endDate: daysAgo(3) };
	const before = { startDate: daysAgo(58), endDate: daysAgo(31) };
	const [current, previous, pairs, daily, older, previousQueries] = await Promise.all([
		searchAnalytics(ctx, s, token, { ...window, dimensions: ["page"] }),
		searchAnalytics(ctx, s, token, { ...before, dimensions: ["page"] }),
		searchAnalytics(ctx, s, token, { ...window, dimensions: ["page", "query"], rowLimit: 10_000 }),
		searchAnalytics(ctx, s, token, { startDate: daysAgo(486), endDate: daysAgo(3), dimensions: ["date"] }),
		// The same 28 days six months ago, to spot slow declines.
		searchAnalytics(ctx, s, token, { startDate: daysAgo(212), endDate: daysAgo(185), dimensions: ["page"] }),
		searchAnalytics(ctx, s, token, { ...before, dimensions: ["query"] }),
	]);
	const next = snapshots(current, previous, pairs, now(), { older, previousQueries });
	return saveSnapshots(ctx, next, daily, s.gscSiteUrl, window.endDate, now(), "direct");
}

type Feed = {
	load: () => Promise<ReportSummary[]>;
	inspections?: () => Promise<Snapshot | undefined>;
};
const feed = (ctx: PluginContext) => (ctx as PluginContext & { searchFeed?: Feed }).searchFeed;

export async function syncWorker(ctx: PluginContext, property: string) {
	const source = feed(ctx);
	if (!source) return "Search Console is not set up";
	const google = (await source.load()).find((r) => r.engine === "Google Search Console");
	if (!google?.observedAt || google.availability === "unavailable")
		return "No current Google report. Kept the last successful import.";
	const prior = await ctx.kv.get<{ source: string; at: string; property: string }>(GSC_KEY);
	if (prior?.source === "worker" && prior.property === property && prior.at >= google.observedAt)
		return "Latest Google report already imported (" + prior.at.slice(0, 10) + ")";
	const rows = (metrics: ReportMetric[] = [], pairs = false): SearchRow[] =>
		metrics.flatMap((row) => {
			const url = URL.canParse(row.url) ? new URL(row.url) : null;
			if (
				!url ||
				url.origin !== ctx.site?.url ||
				url.username ||
				url.password ||
				url.search ||
				url.hash ||
				(pairs && !row.query)
			)
				return [];
			return [
				{
					keys: pairs ? [row.url, row.query!] : [row.url],
					clicks: row.clicks,
					impressions: row.impressions,
					ctr: row.ctr,
					position: row.position ?? 0,
				},
			];
		});
	// Worker query rows are grouped by page and query. Combine the previous
	// period by query before comparing it with the current site-wide numbers.
	const before = new Map<string, Totals>();
	for (const pair of rows(google.previousQueries, true)) add(before, pair.keys[1]!, pair);
	const previousQueries = [...before].map(([query, t]) => ({
		keys: [query],
		...stats(t),
		ctr: t.impressions ? t.clicks / t.impressions : 0,
	}));
	const next = snapshots(
		rows(google.pages),
		rows(google.previousPages),
		rows(google.queries, true),
		google.observedAt,
		{ previousQueries },
	);
	// A limited or missing report is not evidence of a decline.
	if (!google.previousPages || google.partial) {
		const present = new Set(rows(google.pages).map((r) => pagePath(r.keys[0]!)));
		next.pages = next.pages.filter((p) => present.has(p.path));
	}
	return saveSnapshots(ctx, next, [], property, google.end, google.observedAt, "worker");
}

export async function syncWorkerInspections(ctx: PluginContext, force = false) {
	const loader = feed(ctx)?.inspections;
	if (!loader) return "Search Console is not set up";
	const snapshot = await loader();
	if (!snapshot) return "No verified Google inspection report yet";
	const cached = await ctx.kv.get<string>("worker:inspected");
	if (!force && cached && cached >= snapshot.observedAt) return "Latest inspections already imported";
	const rows = new Map(snapshot.rows.map((r) => [r.url, r]));
	const tracked = store(ctx).tracked;
	const updates = [];
	for (const { id, data } of await queryAll(tracked, {}, 20000)) {
		const row = rows.get(data.url);
		if (!row || (row.state && row.state !== "available")) continue;
		const inspectedAt = row.inspectedAt || snapshot.observedAt;
		if (data.inspectedAt && data.inspectedAt >= inspectedAt) continue;
		const known = row.verdict === "indexed" || row.verdict === "not-indexed";
		const index = known
			? {
					indexed: row.verdict === "indexed",
					coverage: row.coverage ?? "",
					googleCanonical: row.googleCanonical ?? "",
					userCanonical: "",
					lastCrawl: row.lastCrawlTime ?? "",
				}
			: undefined;
		updates.push({ id, data: { ...data, index, inspectedAt, lastError: "" } });
	}
	if (updates.length) await tracked.putMany(updates);
	await ctx.kv.set("worker:inspected", snapshot.observedAt);
	return (
		"Imported " + updates.length + " updated Google inspections. Fresh checks run through the search worker."
	);
}

async function saveSnapshots(
	ctx: PluginContext,
	next: ReturnType<typeof snapshots>,
	daily: SearchRow[],
	property: string,
	end: string,
	at: string,
	source: "direct" | "worker",
) {
	const db = store(ctx);
	const [oldPages, oldQueries] = await Promise.all([
		queryAll(db.pages, {}, MAX_PAGES),
		queryAll(db.queries, {}, 1_000),
	]);
	// GA4 numbers come from another job and survive this one.
	const ga4 = new Map(oldPages.map((row) => [row.id, row.data.ga4]));
	await replaceRows(
		db.pages,
		oldPages.map((r) => r.id),
		next.pages.map((page) => {
			const id = pageId(page.path);
			const kept = ga4.get(id);
			return { id, data: kept ? { ...page, ga4: kept } : page };
		}),
	);
	await replaceRows(
		db.queries,
		oldQueries.map((r) => r.id),
		next.queries.map((query) => ({ id: hashId(query.query), data: query })),
	);
	const series: DailyTotal[] = daily.map((r) => ({
		date: r.keys[0]!,
		clicks: r.clicks,
		impressions: r.impressions,
		ctr: r.ctr,
		position: r.position,
	}));
	await ctx.kv.set(DAILY_KEY, series);

	if (next.total) {
		// The latest month is overwritten daily; earlier ones keep their last snapshot.
		await saveHistory(ctx, "gsc", property, [
			{
				month: end.slice(0, 7),
				source: "gsc",
				bands: next.bands,
				keywords: next.total,
				traffic: next.pages.reduce((sum, p) => sum + p.clicks, 0),
			},
		]);
	}
	await defaultKeywords(ctx, next.pages);
	await ctx.kv.set(GSC_KEY, { at, property, source });
	return `Synced ${next.pages.length} pages and ${next.queries.length} queries`;
}

/** A post's default keyword is its top query. Tracked or hand-picked keywords are left alone. */
async function defaultKeywords(ctx: PluginContext, pages: PageSnapshot[]): Promise<void> {
	const top = new Map(pages.map((p) => [p.path, p.topQuery]));
	const { tracked } = store(ctx);
	for (const { id, data } of await queryAll(tracked, {}, 20000)) {
		const keyword = top.get(pagePath(data.url));
		if (!keyword || keyword === data.keyword || data.tracking || data.keywordManual) continue;
		await tracked.put(id, { ...data, keyword, history: [], position: null, delta7: null, delta30: null });
	}
}

export async function syncAnalytics(ctx: PluginContext): Promise<string> {
	const s = await loadSettings(ctx);
	if (!ga4Enabled(s)) return s.analyticsDate ? "Showing the latest worker report from "+s.analyticsDate.slice(0,10) : "GA4 is not set up";
	const token = await googleToken(ctx, s);
	const [rows, views] = await Promise.all([ga4LandingPages(ctx, s, token), ga4PageViews(ctx, s, token)]);
	await ctx.kv.set(VIEWS_KEY, views);
	const byId = new Map(rows.map((row) => [pageId(row.path), row]));
	const { pages } = store(ctx);
	const stored = await queryAll(pages, {}, MAX_PAGES);
	const changed = stored.flatMap(({ id, data }) => {
		const row = byId.get(id);
		if (!row && !data.ga4) return [];
		const { ga4: _, ...rest } = data;
		return [
			{
				id,
				data: row
					? {
							...rest,
							ga4: { sessions: row.sessions, engagementRate: row.engagementRate, keyEvents: row.keyEvents },
						}
					: rest,
			},
		];
	});
	for (let i = 0; i < changed.length; i += 50) await pages.putMany(changed.slice(i, i + 50));
	return `Added GA4 data to ${changed.filter((c) => "ga4" in c.data).length} pages`;
}
