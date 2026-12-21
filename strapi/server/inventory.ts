import { readFile, stat } from "node:fs/promises";
import type { Core } from "@strapi/strapi";
import type { Site } from "./config";

type Inspection = {
	inspectedAt?: string;
	url: string;
	coverage?: string;
	state?: string;
	lastCrawlTime?: string;
	verdict?: string;
	googleCanonical?: string;
	kind?: string;
	country?: string;
};
export type Snapshot = { observedAt: string; rows: Inspection[] };

function normalize(snapshot: Snapshot, site: Site) {
	if (
		!Array.isArray(snapshot.rows) ||
		snapshot.rows.length > 20000 ||
		!Number.isFinite(Date.parse(snapshot.observedAt))
	) {
		throw new Error("Expected a dated inspection of at most 20,000 URLs");
	}
	const map = new Map<string, Inspection>();
	for (const row of snapshot.rows) {
		const u = new URL(row.url);
		if (u.origin !== site.origin || u.username || u.password || u.search || u.hash || map.has(u.pathname)) {
			throw new Error("Inventory requires unique canonical URLs on the configured site");
		}
		map.set(u.pathname, row);
	}
	return map;
}

function status(row?: Inspection) {
	if (!row || (row.state && row.state !== "available")) return "Unavailable";
	if (row.verdict === "indexed") return "Indexed";
	if (row.coverage === "URL is unknown to Google" || row.verdict === "unknown") return "Unknown";
	if (row.coverage?.startsWith("Discovered")) return "Discovered";
	if (row.coverage?.startsWith("Crawled")) return "Crawled, excluded";
	return row.verdict === "not-indexed" ? "Excluded" : "Unavailable";
}

export function compare(site: Site, current: Snapshot, previous?: Snapshot) {
	if (previous && Date.parse(previous.observedAt) >= Date.parse(current.observedAt)) {
		throw new Error("The baseline must be older than the current report");
	}
	const before = previous && normalize(previous, site);
	const rows = [...normalize(current, site)].map(([path, r]) => {
		const prior = before?.get(path);
		const was = status(prior),
			now = status(r);
		const later =
			!!r.lastCrawlTime &&
			!!prior?.lastCrawlTime &&
			Date.parse(r.lastCrawlTime) > Date.parse(prior.lastCrawlTime);
		const lost = was === "Indexed" && now !== "Indexed" && now !== "Unavailable";
		const issue = lost
			? "Lost indexing"
			: now === "Unavailable"
				? "Missing data"
				: was === "Discovered" && now === "Unknown"
					? "Lost discovery"
					: now === "Unknown"
						? "Check discovery"
						: now === "Discovered"
							? "Await crawl"
							: now === "Indexed"
								? "Monitor"
								: "Review exclusion";
		return {
			path,
			was,
			now,
			later,
			issue,
			kind: String(r.kind ?? ""),
			market: String(r.country ?? ""),
			crawl: r.lastCrawlTime?.slice(0, 10) || "",
			canonical: r.googleCanonical ? (r.googleCanonical === r.url ? "Self" : "Different") : "Unreported",
		};
	});
	const priority = [
		"Lost indexing",
		"Lost discovery",
		"Review exclusion",
		"Check discovery",
		"Await crawl",
		"Missing data",
		"Monitor",
	];
	return {
		observedAt: current.observedAt,
		baseline: previous?.observedAt,
		rows: rows.sort(
			(a, b) => priority.indexOf(a.issue) - priority.indexOf(b.issue) || a.path.localeCompare(b.path),
		),
	};
}
export type Report = ReturnType<typeof compare> & { note?: string };

async function read(file: string): Promise<Snapshot> {
	const info = await stat(file);
	if (!info.isFile() || info.size > 32 * 1024 * 1024)
		throw new Error("Expected an inspection file up to 32 MB");
	return JSON.parse(await readFile(file, "utf8"));
}
export async function inventory(site: Site, strapi: Core.Strapi): Promise<Report | null> {
	if (site.loadInspections && !site.inventoryFile) {
		const report = await site.loadInspections(strapi);
		if (!report) return null;
		return { ...compare(site, report.current, report.previous), note: report.note };
	}
	if (!site.inventoryFile) return null;
	return compare(
		site,
		await read(site.inventoryFile),
		site.previousInventoryFile ? await read(site.previousInventoryFile) : undefined,
	);
}
