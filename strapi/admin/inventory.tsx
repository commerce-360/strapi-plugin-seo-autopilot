import { useEffect, useState } from "react";
import { post, type Site } from "./client";
import type { Report } from "../server/inventory";

export function Inventory({ site }: { site: Site }) {
	const [data, set] = useState<Report | null>();
	const [error, failed] = useState(false);
	const [term, search] = useState("");
	const [choice, select] = useState("");
	const [status, filter] = useState("");
	const [offset, page] = useState(0);
	useEffect(() => {
		post<Report | null>("inventory", {})
			.then(set)
			.catch(() => failed(true));
	}, []);
	if (!data)
		return (
			<section className="sap-report">
				<h1>Index recovery</h1>
				<p>
					{error
						? "Could not load the report. Check its date, file permissions and site origin."
						: data === null
							? "Connect an inspection report with inventoryFile in the server configuration. No Google credentials are needed to read a report."
							: "Reading the latest inspection…"}
				</p>
			</section>
		);
	const rows = data.rows.filter(
		(row) =>
			(!choice || choice === row.issue) &&
			(!status || status === row.now) &&
			(row.path + " " + row.market + " " + row.kind).toLowerCase().includes(term.trim().toLowerCase()),
	);
	const size = 50;
	return (
		<section className="sap-report">
			<h1>Index recovery</h1>
			<p>
				{site.origin} · Inspected {data.observedAt.slice(0, 10)}{" "}
				{data.baseline ? "compared with " + data.baseline.slice(0, 10) : "· No baseline"}
			</p>
			<div className="sap-metrics">
				{["", "Indexed", "Crawled, excluded", "Discovered", "Unknown", "Unavailable"].map((k) => (
					<button
						type="button"
						key={k}
						aria-pressed={k === status}
						onClick={() => {
							filter(k);
							page(0);
							select("");
						}}
					>
						{k || "All URLs"}
						<strong>{data.rows.filter((r) => !k || r.now === k).length.toLocaleString()}</strong>
					</button>
				))}
			</div>
			<div className="sap-fields">
				<input
					type="search"
					aria-label="Search paths and markets"
					placeholder="Filter by path, market or page type"
					value={term}
					onChange={(e) => {
						search(e.target.value);
						page(0);
					}}
				/>
				<select
					aria-label="Review reason"
					value={choice}
					onChange={(e) => {
						select(e.target.value);
						filter("");
						page(0);
					}}
				>
					<option value="">All review reasons</option>
					{[...new Set(data.rows.map((r) => r.issue))].map((k) => (
						<option key={k}>{k}</option>
					))}
				</select>
				<span role="status">{rows.length.toLocaleString()} URLs</span>
			</div>
			<div className="sap-table">
				<table>
					<thead>
						<tr>
							{["Path", "Review", "Before", "Latest", "Last crawl", "Canonical"].map((k) => (
								<th key={k}>{k}</th>
							))}
						</tr>
					</thead>
					<tbody>
						{rows.slice(offset, offset + size).map((r) => (
							<tr key={r.path}>
								<td>
									<a href={site.origin + r.path} target="_blank" rel="noopener noreferrer">
										{r.path}
									</a>
								</td>
								<td>{r.issue}</td>
								<td>{r.was}</td>
								<td>{r.now}</td>
								<td>
									{r.crawl || "—"} {r.later ? "· New" : ""}
								</td>
								<td>{r.canonical}</td>
							</tr>
						))}
					</tbody>
				</table>
			</div>
			<div className="sap-pager">
				<button disabled={!offset} onClick={() => page(offset - size)}>
					Previous
				</button>
				{rows.length ? offset + 1 : 0}–{Math.min(offset + size, rows.length)}
				<button disabled={offset + size >= rows.length} onClick={() => page(offset + size)}>
					Next
				</button>
			</div>
			<p>
				These are stored Google observations. An unavailable observation does not count as a loss. Compare changed
				pages only after the next crawl.
			</p>
		</section>
	);
}
