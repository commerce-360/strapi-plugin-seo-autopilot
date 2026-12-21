import { useState } from "react";
import { openWriter } from "../../src/admin/api";
import type { Pilot, ReportSummary } from "../server/config";
import { Lines } from "../../src/admin/charts";
import { TONES } from "../../src/admin/kit";
import { number } from "../../src/lib/format";
import { Card, DataTable } from "../../src/admin/ui";

export function Reports({ reports }: { reports?: ReportSummary[] }) {
	if (!reports?.length) return null;
	const count = (n: number | null) => (n == null ? "—" : n.toLocaleString());
	return (
		<Card title="Latest search reports">
			<DataTable
				columns={[
					"Search engine",
					"Reporting period",
					"Clicks",
					"Impressions",
					"CTR",
					"Avg. position",
					"Status",
				]}
				empty="No reports yet"
				rows={reports.map((r) => ({
					key: r.engine,
					cells: [
						r.engine,
						r.start + " – " + r.end,
						count(r.clicks),
						count(r.impressions),
						r.ctr == null ? "—" : (r.ctr * 100).toFixed(2) + "%",
						r.position == null ? "—" : r.position.toFixed(1),
						r.partial ? r.availability + " · limited rows" : r.availability,
					],
				}))}
			/>
		</Card>
	);
}

export function SearchRows({ reports, kind }: { reports?: ReportSummary[]; kind: "pages" | "queries" }) {
	if (!reports?.some((row) => row[kind]?.length)) return null;
	return (
		<details>
			<summary>Search engine reports by URL</summary>
			{reports?.map((report) => {
				const rows = report[kind];
				if (!rows?.length) return null;
				return (
					<Card
						key={report.engine}
						title={report.engine + " · " + (report.queryPeriod || report.start + " – " + report.end)}
					>
						<DataTable
							empty="No observations"
							columns={[
								...(kind === "queries" ? ["Query"] : []),
								"Page",
								"Clicks",
								"Impressions",
								"CTR",
								"Avg. position",
							]}
							rows={rows.map((row, i) => ({
								key: String(i),
								cells: [
									...(kind === "queries" ? [row.query] : []),
									<a href={row.url} target="_blank" rel="noreferrer">
										{new URL(row.url).pathname}
									</a>,
									row.clicks.toLocaleString(),
									row.impressions.toLocaleString(),
									(row.ctr * 100).toFixed(2) + "%",
									row.position?.toFixed(1) ?? "—",
								],
							}))}
						/>
					</Card>
				);
			})}
		</details>
	);
}

export function googleReport(reports?: ReportSummary[]) {
	return reports?.find((r) => r.engine === "Google Search Console" && r.availability === "observed");
}

export function ReportTrend({
	report,
	days,
	metric,
}: {
	report: ReportSummary;
	days: number;
	metric: "clicks" | "impressions" | "position";
}) {
	const since = Date.parse(report.end) - (days - 1) * 86400000;
	const samples = (report.trend ?? []).filter((r) => Date.parse(r.date) >= since && r[metric] != null);
	return (
		<>
			{samples.length > 1 && (
				<Lines
					x={samples.map((r) => r.date)}
					format={metric === "position" ? (n) => n.toFixed(1) : number}
					series={[
						{
							name: metric === "position" ? "Average position" : metric,
							color: TONES.blue,
							data: samples.map((r) => r[metric]!),
							fill: true,
						},
					]}
				/>
			)}
			<p className="sa-muted">
				Each point covers the 28 days ending on the displayed date.{" "}
				{samples.length < 2 ? "Waiting for a second measured window." : ""}{" "}
				{report.partial && "Google returned a limited set of pages or queries."}
			</p>
		</>
	);
}

export function MarketResearch({
	pilot,
	view,
}: {
	pilot?: Pilot | null;
	view: "rankings" | "competitors" | "opportunities";
}) {
	const [term, setTerm] = useState("");
	if (!pilot) return null;
	const rows: Array<Pilot["rows"][number] | Pilot["opportunities"][number]> =
		view === "opportunities" ? pilot.opportunities : pilot.rows;
	const visible = rows.filter((r) => (r.country + " " + r.query).toLowerCase().includes(term.toLowerCase()));
	return (
		<Card title={"OpenSEO · mobile " + view + " · " + pilot.observedAt.slice(0, 10)}>
			<input
				aria-label="Filter OpenSEO results"
				className="rounded border border-kumo-line px-3 py-2"
				placeholder="Search by country code or keyword"
				value={term}
				onChange={(e) => setTerm(e.target.value)}
			/>
			<DataTable
				size={10}
				empty="No matching OpenSEO results in this report."
				columns={[
					"Market",
					"Query",
					"Target",
					"Search volume",
					...(view === "competitors"
						? ["Competing domains"]
						: view === "rankings"
							? ["Rank", "Previous", "Checked"]
							: ["Action"]),
				]}
				rows={visible.map((row) => ({
					key: row.country + "-" + row.query,
					cells: [
						row.country,
						row.query,
						<a href={row.url} target="_blank" rel="noreferrer">
							{new URL(row.url).pathname}
						</a>,
						row.searchVolume ?? "—",
						...("position" in row
							? view === "competitors"
								? [row.competitors.map((c) => new URL(c.url).hostname + " #" + c.position).join(", ") || "—"]
								: [
										row.position ?? (row.checkedAt ? "Outside results" : "Unchecked"),
										row.previousPosition ?? "—",
										row.checkedAt?.slice(0, 10) ?? "—",
									]
							: [
									<button className="sa-link" onClick={() => openWriter({ keyword: row.query })}>
										Open in Writer
									</button>,
								]),
					],
				}))}
			/>
		</Card>
	);
}
