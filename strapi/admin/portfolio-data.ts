import type { Summary, Priority } from "../server/portfolio";

export type Digest = { week: string; text: string; generatedAt: string; declining?: number; unindexed?: number };
export function total(rows: Summary[], engine: string) {
	// Only combine properties with identical windows. Prefer the window with the most coverage.
	const buckets = new Map<string, { clicks: number; impressions: number; count: number; period: string }>();
	for (const row of rows) {
		const report = row.search.find((r) => r.engine === engine);
		if (!report) continue;
		const period = report.start + " – " + report.end;
		const bucket = buckets.get(period) ?? { clicks: 0, impressions: 0, count: 0, period };
		bucket.clicks += report.clicks;
		bucket.impressions += report.impressions;
		bucket.count++;
		buckets.set(period, bucket);
	}
	return [...buckets.values()].sort((a, b) => b.count - a.count || b.period.localeCompare(a.period))[0];
}
export function rank(rows: (Priority & { domain: string; id: string })[]) {
	return rows
		.slice()
		.sort(
			(a, b) =>
				(b.gain ?? -1) - (a.gain ?? -1) || a.domain.localeCompare(b.domain) || a.subject.localeCompare(b.subject),
		);
}
export const fmt = (n: number | null | undefined) =>
	n == null ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: 1 });
export function combined(reports: { domain: string; report: Digest | null | undefined }[]) {
	const week = reports
		.map((r) => r.report?.week)
		.filter((w): w is string => !!w)
		.sort()
		.at(-1);
	if (!week) return null;
	const included = reports.filter((r) => r.report?.week === week);
	const missing = reports.filter((r) => r.report?.week !== week);
	const declining = included.reduce((sum, r) => sum + (r.report?.declining ?? 0), 0);
	const unindexed = included.reduce((sum, r) => sum + (r.report?.unindexed ?? 0), 0);
	const overview =
		fmt(declining) +
		(declining === 1 ? " page" : " pages") +
		" with declining traffic · " +
		fmt(unindexed) +
		(unindexed === 1 ? " tracked page" : " tracked pages") +
		" reported unindexed";
	const text = [
		"Weekly SEO digest · " + week,
		included.length + " of " + reports.length + " websites",
		overview,
		...(missing.length ? ["Unavailable this week · " + missing.map((s) => s.domain).join(", ")] : []),
		"",
		...included.map((s) => s.report!.text),
	].join("\n\n");
	return { week, text, included, overview };
}
