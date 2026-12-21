import type { ReportSummary } from "../server/config";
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
						r.availability,
					],
				}))}
			/>
		</Card>
	);
}

export function SearchRows({ reports, kind }: { reports?: ReportSummary[]; kind: "pages" | "queries" }) {
	return (
		<>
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
		</>
	);
}
