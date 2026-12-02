/** Keyword math shared by the server and the admin pages: bands, merging sources and page totals. Pure. */
import type { Band, CitedFeature, KeywordRecord, PageSnapshot, QuerySnapshot } from "../types";
import { pagePath } from "./format";
import { terms } from "./links";

export const BAND_LABELS = ["1-3", "4-10", "11-20", "21-50", "51+"] as const;

/** Positions are averages in Search Console, so a band ends halfway to the next whole number. */
export const bandOf = (position: number): Band =>
	position < 3.5 ? 0 : position < 10.5 ? 1 : position < 20.5 ? 2 : position < 50.5 ? 3 : 4;

export type Bands = [number, number, number, number, number];

export function countBands(positions: (number | null)[]): Bands {
	const bands: Bands = [0, 0, 0, 0, 0];
	for (const position of positions) if (position) bands[bandOf(position)]++;
	return bands;
}

/** One keyword we rank for, from Search Console and DataForSEO together. */
export interface KeywordRow {
	keyword: string;
	intent: string | null;
	volume: number | null;
	difficulty: number | null;
	cpc: number | null;
	position: number;
	/** Places gained. Positive is better. Null without an earlier position. */
	change: number | null;
	/** Search Console, last 28 days. Null for keywords only DataForSEO reports. */
	clicks: number | null;
	impressions: number | null;
	/** DataForSEO monthly estimate. */
	traffic: number | null;
	/** Path of our ranking page. */
	path: string;
	features: string[];
	citedIn: CitedFeature[];
	branded: boolean;
	source: "gsc" | "dfs";
}

export const isBranded = (keyword: string, brandTerms: string[]) => {
	const words = ` ${terms(keyword).join(" ")} `;
	const squeezed = keyword.toLowerCase().replace(/\s+/g, "");
	return brandTerms.some((term) => {
		const wanted = terms(term).join(" ");
		// Brand names are often typed without their spaces.
		return Boolean(wanted) && (words.includes(` ${wanted} `) || squeezed.includes(wanted.replace(/ /g, "")));
	});
};

/**
 * Search Console wins where both report a keyword: position, clicks and page are real. DataForSEO
 * adds volume, difficulty, intent and result features, and the keywords Search Console leaves out.
 */
export function mergeKeywords(queries: QuerySnapshot[], records: KeywordRecord[], brandTerms: string[]): KeywordRow[] {
	const byKeyword = new Map(records.map((r) => [r.keyword.toLowerCase(), r]));
	const rows: KeywordRow[] = queries.map((q) => {
		const key = q.query.toLowerCase();
		const known = byKeyword.get(key);
		byKeyword.delete(key);
		return {
			keyword: q.query,
			intent: known?.intent ?? null,
			volume: known?.volume ?? null,
			difficulty: known?.difficulty ?? null,
			cpc: known?.cpc ?? null,
			position: q.position,
			change: q.prevPosition ? q.prevPosition - q.position : null,
			clicks: q.clicks,
			impressions: q.impressions,
			traffic: known?.traffic ?? null,
			path: q.bestPath,
			features: known?.features ?? [],
			citedIn: known?.citedIn ?? [],
			branded: isBranded(q.query, brandTerms),
			source: "gsc",
		};
	});
	for (const record of byKeyword.values()) {
		// Metrics fetched for a query that has since left Search Console are not a ranking.
		if (!record.position) continue;
		rows.push({
			keyword: record.keyword,
			intent: record.intent,
			volume: record.volume,
			difficulty: record.difficulty,
			cpc: record.cpc,
			position: record.position,
			change: record.previousPosition ? record.previousPosition - record.position : null,
			clicks: null,
			impressions: null,
			traffic: record.traffic,
			path: record.url ? pagePath(record.url) : "",
			features: record.features,
			citedIn: record.citedIn,
			branded: isBranded(record.keyword, brandTerms),
			source: "dfs",
		});
	}
	return rows.sort((a, b) => (b.clicks ?? 0) - (a.clicks ?? 0) || (b.volume ?? 0) - (a.volume ?? 0));
}

export interface PageTotal {
	path: string;
	/** Search Console clicks, else the DataForSEO estimate. */
	visits: number;
	estimated: boolean;
	keywords: number;
	topKeyword: string;
	/** Change in clicks, percent. */
	change: number | null;
}

export function pageTotals(rows: KeywordRow[], pages: PageSnapshot[]): PageTotal[] {
	const grouped = new Map<string, KeywordRow[]>();
	for (const row of rows) {
		if (!row.path) continue;
		const list = grouped.get(row.path);
		if (list) list.push(row);
		else grouped.set(row.path, [row]);
	}
	const snapshots = new Map(pages.map((p) => [p.path, p]));
	const paths = new Set([...grouped.keys(), ...snapshots.keys()]);
	return [...paths]
		.map((path) => {
			const own = grouped.get(path) ?? [];
			const snapshot = snapshots.get(path);
			const best = [...own].sort(
				(a, b) => (b.clicks ?? 0) - (a.clicks ?? 0) || (b.traffic ?? 0) - (a.traffic ?? 0) || (b.volume ?? 0) - (a.volume ?? 0),
			)[0];
			return {
				path,
				visits: snapshot ? snapshot.clicks : Math.round(own.reduce((sum, r) => sum + (r.traffic ?? 0), 0)),
				estimated: !snapshot,
				// Search Console reports up to 50 queries per page, more than the site-wide list keeps.
				keywords: Math.max(own.length, snapshot?.queries.length ?? 0),
				topKeyword: snapshot?.topQuery || best?.keyword || "",
				change: snapshot?.change ?? null,
			};
		})
		.sort((a, b) => b.visits - a.visits || b.keywords - a.keywords);
}

export interface FolderTotal {
	folder: string;
	pages: number;
	visits: number;
	keywords: number;
}

/** Totals by first path segment. Pages at the root are grouped under "/". */
export function folderTotals(pages: PageTotal[]): FolderTotal[] {
	const folders = new Map<string, FolderTotal>();
	for (const page of pages) {
		const parts = page.path.split("/").filter(Boolean);
		const folder = parts.length > 1 ? `/${parts[0]}/` : "/";
		const total = folders.get(folder) ?? { folder, pages: 0, visits: 0, keywords: 0 };
		total.pages++;
		total.visits += page.visits;
		total.keywords += page.keywords;
		folders.set(folder, total);
	}
	return [...folders.values()].sort((a, b) => b.visits - a.visits);
}

export interface IntentTotal {
	intent: string;
	keywords: number;
	clicks: number;
}

export const INTENTS = ["informational", "navigational", "commercial", "transactional"] as const;

export function intentTotals(rows: KeywordRow[]): IntentTotal[] {
	const totals = new Map<string, IntentTotal>(INTENTS.map((intent) => [intent, { intent, keywords: 0, clicks: 0 }]));
	for (const row of rows) {
		const total = totals.get((row.intent ?? "").toLowerCase());
		if (!total) continue;
		total.keywords++;
		total.clicks += row.clicks ?? 0;
	}
	return [...totals.values()];
}

/** The largest gains and losses among keywords with enough searches to matter. */
export function movers(rows: KeywordRow[], count = 3) {
	const moved = rows.filter((r) => r.change !== null && Math.abs(r.change) >= 1 && ((r.impressions ?? 0) >= 10 || (r.volume ?? 0) >= 10));
	const sorted = [...moved].sort((a, b) => b.change! - a.change!);
	return {
		up: sorted.filter((r) => r.change! > 0).slice(0, count),
		down: sorted.filter((r) => r.change! < 0).reverse().slice(0, count),
	};
}
