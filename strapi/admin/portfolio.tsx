import { useEffect, useState } from "react";
import { request, siteHref, type Site } from "./client";
import type { Priority, Summary } from "../server/portfolio";
import { providers, groups, type Provider } from "../connections";
import { combined, fmt, rank, total, type Digest } from "./portfolio-data";
import { NUMBER_WEEKDAYS, NUMBER_HOURS } from "../../src/services/numbers-schedule-utils";

type Row = { overview?: Summary; weekly?: Digest | null; opportunities?: Priority[]; failed?: boolean };
type Result = { id: string; ok: boolean; message: string };
type Panel = "overview" | "weekly" | "opportunities" | "integrations";
const labels = {
	overview: "Performance",
	opportunities: "Opportunities",
	weekly: "Weekly digest",
	integrations: "Integrations",
};
const domain = (s: Site) => new URL(s.origin).hostname;
const engines = ["Google Search Console", "Bing Webmaster Tools"];
const sorts = [
	"Website",
	"Clicks",
	"Impressions",
	"CTR",
	"Position",
	"Views",
	"Indexed",
	"Audit",
	"Issues",
	"Mobile",
];
const openSettings = (id: string) => siteHref("settings#integrations", id);
const status = (on: boolean) =>
	on ? <span className="pf-on">Connected</span> : <span className="pf-muted">Missing</span>;
function metric(row: Summary | undefined, engine: string) {
	const r = row?.search.find((m) => m.engine === engine);
	return [
		null,
		r?.clicks,
		r?.impressions,
		r?.ctr == null ? null : r.ctr * 100,
		r?.position,
		row?.analytics?.views,
		row?.indexing?.indexed,
		row?.health?.score,
		row?.health?.issues,
		row?.speed,
	];
}
function card(name: string, value: string, sub: string) {
	return (
		<div>
			<span>{name}</span>
			<strong>{value}</strong>
			<small>{sub}</small>
		</div>
	);
}

export function Portfolio({ sites, manage }: { sites: Site[]; manage: boolean }) {
	const [tab, choose] = useState<Panel>("overview");
	const section = tab === "integrations" ? "overview" : tab;
	const [data, set] = useState<Record<string, Row>>({});
	const [version, reload] = useState(0);
	const [term, filter] = useState("");
	const [selection, select] = useState<string[]>([]);
	const [only, compare] = useState(false);
	const [engine, switchEngine] = useState(engines[0]);
	const [order, sort] = useState({ column: 0, asc: true });
	const [running, lock] = useState(false);
	const [results, show] = useState<Result[]>([]);
	const [operation, change] = useState("audit");
	const [frequency, freq] = useState("daily");
	const [hour, time] = useState(1);
	const [weekday, day] = useState(1);
	const [provider, setProvider] = useState<Provider>("treg");
	const [source, link] = useState("");
	const [limit, more] = useState(25);
	const [confirm, review] = useState(false);
	const key = sites.map((s) => s.id).join(",");
	useEffect(() => {
		let cancelled = false,
			next = 0;
		const run = async () => {
			while (next < sites.length && !cancelled) {
				const s = sites[next++];
				try {
					const value = await request(manage ? "summary" : "report", { section }, s.id);
					if (!cancelled) set((old) => ({ ...old, [s.id]: { [section]: value } }));
				} catch {
					if (!cancelled) set((old) => ({ ...old, [s.id]: { failed: true } }));
				}
			}
		};
		set({});
		void run();
		void run();
		return () => {
			cancelled = true;
		};
	}, [key, section, version, manage]);
	const loaded = sites.filter((s) => data[s.id]?.failed || data[s.id]?.[section] !== undefined);
	const failures = loaded.filter((s) => data[s.id].failed);
	const done = loaded.length === sites.length;
	const selected = sites.filter((s) => selection.includes(s.id));
	const view = sites.filter(
		(s) => (!only || selection.includes(s.id)) && domain(s).includes(term.trim().toLowerCase()),
	);
	const any = view.length > 0 && view.every((s) => selection.includes(s.id));
	function toggle(ids: string[], on: boolean) {
		const next = on ? [...new Set([...selection, ...ids])] : selection.filter((id) => !ids.includes(id));
		select(next);
		if (!next.length) compare(false);
		review(false);
	}
	const rows = view.flatMap((s) => data[s.id]?.overview ?? []);
	const coverage = total(rows, engine);
	const seen = rows.filter((r) => r.indexing);
	const audited = rows.filter((r) => r.health);
	const inspected = seen.reduce((n, r) => n + r.indexing!.observed, 0);
	const indexed = seen.reduce((n, r) => n + r.indexing!.indexed, 0);
	const ranked = rank(
		view.flatMap((s) => (data[s.id]?.opportunities ?? []).map((p) => ({ ...p, domain: domain(s), id: s.id }))),
	);
	const digest = combined(view.map((s) => ({ domain: domain(s), report: data[s.id]?.weekly })));
	const sorted = view.slice().sort((a, b) => {
		const index = order.column;
		const diff = domain(a).localeCompare(domain(b));
		if (index === 0 || tab !== "overview") return diff * (order.asc ? 1 : -1);
		const x = metric(data[a.id]?.overview, engine)[index],
			y = metric(data[b.id]?.overview, engine)[index];
		if (x == null || y == null) return x == null && y == null ? diff : x == null ? 1 : -1;
		return (x - y) * (order.asc ? 1 : -1) || diff;
	});
	const connecting = tab === "integrations";
	const bulk = manage && (tab === "overview" || connecting);
	const sources = sites.filter((s) => {
		const info = data[s.id]?.overview?.integrations;
		return (
			info?.direct[provider] &&
			!info.links[provider] &&
			!info.locked.includes(provider) &&
			!selection.includes(s.id)
		);
	});
	const allowed =
		!running &&
		done &&
		selected.length > 0 &&
		(!connecting || source === "local" || sources.some((s) => s.id === source));
	async function execute() {
		if (!confirm || !allowed) return;
		lock(true);
		review(false);
		show([]);
		const batches = connecting ? [selection] : selection.map((id) => [id]);
		try {
			for (const ids of batches) {
				try {
					const response = await request<Result[]>(
						"batch",
						connecting
							? { operation: "connect", ids, source: source === "local" ? null : source, provider }
							: { operation, ids, frequency, hour, weekday },
					);
					show((prev) => prev.concat(response));
				} catch {
					show((prev) =>
						prev.concat(
							ids.map((id) => ({
								id,
								ok: false,
								message: connecting
									? "Check source credentials, managed settings and existing links."
									: "Could not complete. Reload and retry.",
							})),
						),
					);
				}
			}
		} finally {
			lock(false);
			link("");
			reload((n) => n + 1);
		}
	}
	const opLabel = connecting
		? source === "local"
			? "Restore site settings"
			: "Link " + providers[provider].name
		: operation === "schedule"
			? "Change schedule"
			: operation === "refresh"
				? "Refresh reports"
				: "Run local audits";
	function box(s: Site) {
		return (
			<input
				type="checkbox"
				aria-label={"Select " + domain(s)}
				disabled={running}
				checked={selection.includes(s.id)}
				onChange={(e) => toggle([s.id], e.target.checked)}
			/>
		);
	}
	function siteLink(s: Site) {
		return (
			<a className="pf-name" href={siteHref(manage ? "dashboard" : "portfolio", s.id)}>
				{domain(s)}
			</a>
		);
	}
	function cell(s: Site) {
		const row = data[s.id]?.overview;
		const connection = row?.integrations;
		const m = metric(row, engine);
		const inv = row?.indexing;
		const report = row?.search.find((r) => r.engine === engine);
		return (
			<tr key={s.id}>
				<td>{box(s)}</td>
				<th scope="row">
					{siteLink(s)}
					<small>
						{data[s.id]?.failed
							? "Unavailable"
							: !row
								? "Loading…"
								: connecting
									? row.schedule
									: report
										? report.start + " – " + report.end
										: "No search totals"}
					</small>
				</th>
				{connecting ? (
					connection ? (
						<>
							<td>{status(connection.search)}</td>
							<td>{status(connection.analytics)}</td>
							<td>
								{status(connection.direct.treg)}
								<small>{connection.manual ? "Manual only" : "Check schedule"}</small>
							</td>
							<td>{status(connection.speed)}</td>
							<td>{connection.weekly ? "In Strapi" : "—"}</td>
							<td>
								{Object.entries(connection.links).map(([k, id]) => (
									<small key={k}>
										{providers[k as Provider].name} · {id}
									</small>
								))}
								{!Object.keys(connection.links).length && "Site settings"}
							</td>
							<td>
								<a href={openSettings(s.id)}>Manage →</a>
							</td>
						</>
					) : (
						<td colSpan={7}>—</td>
					)
				) : (
					<>
						{m.slice(1, 5).map((value, i) => (
							<td key={i}>
								{fmt(value)}
								{i === 2 && value != null ? "%" : ""}
							</td>
						))}
						<td title={row?.analytics ? row.analytics.start + " – " + row.analytics.end : "GA4 unavailable"}>
							{fmt(m[5])}
						</td>
						<td>
							{inv ? (
								<>
									<span>
										{fmt(inv.indexed)} / {fmt(inv.observed)}
									</span>
									<small>{fmt(inv.total - inv.observed)} uninspected</small>
								</>
							) : (
								"—"
							)}
						</td>
						<td>
							{row?.health ? (
								<>
									{fmt(row.health.score)}
									<small>{fmt(row.health.pages)} pages</small>
								</>
							) : (
								"—"
							)}
						</td>
						<td>{fmt(m[8])}</td>
						<td>{fmt(m[9])}</td>
					</>
				)}
			</tr>
		);
	}
	const table = (
		<div className="pf-table">
			<table>
				<thead>
					<tr>
						<th>
							<input
								type="checkbox"
								disabled={running || !view.length}
								aria-label="Select all visible websites"
								checked={any}
								onChange={(e) =>
									toggle(
										view.map((s) => s.id),
										e.target.checked,
									)
								}
							/>
						</th>
						{connecting
							? [
									"Website · Schedule",
									"Search",
									"GA4",
									"Treg",
									"Speed",
									"Digest",
									"Inherited from",
									"Settings",
								].map((n) => <th key={n}>{n}</th>)
							: sorts.map((n, i) => (
									<th key={n} aria-sort={i === order.column ? (order.asc ? "ascending" : "descending") : "none"}>
										<button
											type="button"
											onClick={() => sort({ column: i, asc: order.column === i ? !order.asc : i === 0 || i === 4 })}
										>
											{n}
											{i === order.column ? (order.asc ? " ↑" : " ↓") : ""}
										</button>
									</th>
								))}
					</tr>
				</thead>
				<tbody>{sorted.map(cell)}</tbody>
			</table>
		</div>
	);
	return (
		<main className="pf" aria-label="SEO portfolio">
			<div className="pf-wrap">
				<div className="pf-head">
					<div>
						<h1>{!manage && sites.length === 1 ? domain(sites[0]) : "All websites"}</h1>
						<p>
							{manage ? "Search visibility and site health" : "Reports for your assigned websites"} · {sites.length}{" "}
							{sites.length === 1 ? "website" : "websites"}
						</p>
					</div>
					<div className="pf-line">
						<span role="status">
							{done
								? failures.length
									? failures.length + " unavailable"
									: "Reports loaded"
								: loaded.length + " / " + sites.length + " loaded"}
						</span>
						<button type="button" disabled={running} onClick={() => reload((n) => n + 1)}>
							Reload
						</button>
					</div>
				</div>
				<nav aria-label="Portfolio sections">
					{(Object.keys(labels) as Panel[])
						.filter((p) => manage || p !== "integrations")
						.map((p) => (
							<button
								key={p}
								aria-pressed={tab === p}
								disabled={running}
								onClick={() => {
									choose(p);
									review(false);
									show([]);
									more(25);
								}}
							>
								{labels[p]}
							</button>
						))}
				</nav>
				<div className="pf-tools">
					<input
						type="search"
						placeholder="Find a website"
						aria-label="Filter by domain"
						value={term}
						onChange={(e) => filter(e.target.value)}
					/>
					{tab === "overview" && (
						<select aria-label="Search engine" value={engine} onChange={(e) => switchEngine(e.target.value)}>
							{engines.map((n) => (
								<option key={n}>{n}</option>
							))}
						</select>
					)}
					{selected.length > 0 && (
						<>
							<button aria-pressed={only} disabled={running} onClick={() => compare(!only)}>
								{only ? "Show all websites" : "Compare selected"} ({selected.length})
							</button>
							<button disabled={running} onClick={() => toggle(selection, false)}>
								Clear selection
							</button>
						</>
					)}
				</div>
				{failures.length > 0 && (
					<p role="alert">Could not load {failures.map(domain).join(", ")}. Totals exclude those sites.</p>
				)}
				{tab === "overview" && (
					<>
						<div className="pf-stats">
							{card(
								"Search clicks",
								fmt(coverage?.clicks),
								coverage
									? coverage.count + " of " + view.length + " sites · " + coverage.period
									: "No observed totals",
							)}
							{card(
								"Impressions",
								fmt(coverage?.impressions),
								coverage
									? "CTR " +
											(coverage.impressions ? fmt((100 * coverage.clicks) / coverage.impressions) + "%" : "—")
									: "No observed totals",
							)}
							{card(
								"Indexed URLs",
								inspected ? fmt(indexed) + " / " + fmt(inspected) : "—",
								seen.length + (seen.length === 1 ? " site" : " sites") + " with inspection data",
							)}
							{card(
								"Audit issues",
								audited.length ? fmt(audited.reduce((n, r) => n + r.health!.issues, 0)) : "—",
								audited.length + (audited.length === 1 ? " website" : " websites") + " audited",
							)}
						</div>
						<p>
							Search totals combine matching dates only. Views cover up to 28 days in GA4. Indexing counts cover
							inspected URLs. A dash means no measurement.
						</p>
					</>
				)}
				{bulk && (
					<section className="pf-actions" aria-label="Selected websites">
						<div className="pf-line">
							<strong>{selected.length} selected</strong>
							{connecting ? (
								<>
									<select
										aria-label="Provider"
										value={provider}
										disabled={running}
										onChange={(e) => {
											setProvider(e.target.value as Provider);
											link("");
											review(false);
										}}
									>
										{groups.map((p) => (
											<option key={p} value={p}>
												{providers[p].name}
											</option>
										))}
									</select>
									<select
										aria-label="Connection source"
										value={source}
										disabled={running}
										onChange={(e) => {
											link(e.target.value);
											review(false);
										}}
									>
										<option value="">Choose a connection</option>
										<option value="local">Use each site’s settings</option>
										{sources.map((s) => (
											<option key={s.id} value={s.id}>
												Inherit from {domain(s)}
											</option>
										))}
									</select>
								</>
							) : (
								<>
									<select
										aria-label="Bulk action"
										value={operation}
										disabled={running}
										onChange={(e) => {
											change(e.target.value);
											review(false);
										}}
									>
										<option value="audit">Local page audit</option>
										<option value="refresh">Refresh search and analytics</option>
										<option value="schedule">Schedule reports and audits</option>
									</select>
									{operation === "schedule" && (
										<>
											<select
												aria-label="Frequency"
												value={frequency}
												disabled={running}
												onChange={(e) => {
													freq(e.target.value);
													review(false);
												}}
											>
												<option value="daily">Daily</option>
												<option value="weekly">Weekly</option>
											</select>
											{frequency === "weekly" && (
												<select
													aria-label="Weekday"
													value={weekday}
													disabled={running}
													onChange={(e) => {
														day(+e.target.value);
														review(false);
													}}
												>
													{Object.entries(NUMBER_WEEKDAYS).map(([n, l]) => (
														<option key={n} value={n}>
															{l}
														</option>
													))}
												</select>
											)}
											<select
												aria-label="Hour UTC"
												value={hour}
												disabled={running}
												onChange={(e) => {
													time(+e.target.value);
													review(false);
												}}
											>
												{Object.entries(NUMBER_HOURS).map(([n, l]) => (
													<option key={n} value={n}>
														{l}
													</option>
												))}
											</select>
										</>
									)}
								</>
							)}
							{!confirm && (
								<button className="pf-primary" disabled={!allowed} onClick={() => review(true)}>
									{running ? "Working…" : "Review selection"}
								</button>
							)}
						</div>
						{connecting ? (
							<p>
								Configure a provider once with Manage. Select the receiving websites and choose the source. Linked
								credentials follow changes at the source. Properties, recipients and budgets stay local. Worker
								connections remain automatic.
							</p>
						) : (
							<p>
								{operation === "schedule"
									? "Sets the UTC start hour for audits and report imports. Weekly digests and publishing schedules stay unchanged."
									: operation === "audit"
										? "Checks published CMS content without calling external services."
										: "Imports saved worker reports or refreshes directly connected Google properties. Treg and PageSpeed checks are excluded."}
							</p>
						)}
						{confirm && (
							<div className="pf-confirm">
								<p>
									{opLabel} for {selected.map(domain).join(", ")}?
								</p>
								{connecting && source !== "local" && (
									<p>
										This replaces the effective connection until you restore site settings. Direct provider access
										can affect scheduled requests and costs.
									</p>
								)}
								<div className="pf-line">
									<button onClick={() => review(false)}>Cancel</button>
									<button className="pf-primary" disabled={!allowed} onClick={execute}>
										{opLabel}
									</button>
								</div>
							</div>
						)}
						{!!results.length && (
							<details open>
								<summary>
									{results.filter((r) => r.ok).length} completed · {results.filter((r) => !r.ok).length} failed
								</summary>
								{results.map((r) => (
									<p key={r.id}>
										{r.id} · {r.message}
									</p>
								))}
							</details>
						)}
					</section>
				)}
				{!view.length ? (
					<p>No websites match this filter.</p>
				) : section === "overview" ? (
					table
				) : tab === "weekly" ? (
					<Weekly digest={digest} done={done} />
				) : (
					<>
						<h2>Ranked opportunities</h2>
						<p>
							Ordered by estimated additional monthly clicks. Suggestions without estimates follow. Each site
							contributes up to 30 opportunities.
						</p>
						{done && !ranked.length && <p>No opportunities found in the available data.</p>}
						{ranked.slice(0, limit).map((p, i) => (
							<article className="pf-idea" key={i}>
								<div>
									<a href={siteHref(manage ? "opportunities" : "portfolio", p.id)}>{p.domain} ↗</a>
									<h3>
										{p.title} · {p.subject}
									</h3>
									<p>{p.detail}</p>
								</div>
								<strong>{p.gain ? "+" + fmt(p.gain) + " clicks/mo" : "No estimate"}</strong>
							</article>
						))}
						{ranked.length > limit && <button onClick={() => more(limit + 25)}>Show more</button>}
					</>
				)}
			</div>
		</main>
	);
}

function Weekly({ digest, done }: { digest: ReturnType<typeof combined>; done: boolean }) {
	if (!digest) return <p>{done ? "Weekly reports are unavailable for these sites." : "Collecting reports…"}</p>;
	function download() {
		if (!digest) return;
		const url = URL.createObjectURL(new Blob([digest.text], { type: "text/plain;charset=utf-8" }));
		const a = document.createElement("a");
		a.href = url;
		a.download = "weekly-seo-" + digest.week + ".txt";
		a.click();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	}
	return (
		<section>
			<div className="pf-head">
				<div>
					<h2>Week of {digest.week}</h2>
					<p>
						{digest.included.length} {digest.included.length === 1 ? "report" : "reports"} · Private to Strapi
					</p>
				</div>
				<button disabled={!done} onClick={download}>
					Download combined report
				</button>
			</div>
			<p>{digest.overview}</p>
			{digest.included.map(({ domain, report }) => (
				<details className="pf-report" key={domain}>
					<summary>{domain}</summary>
					<p>{report!.text}</p>
				</details>
			))}
		</section>
	);
}
