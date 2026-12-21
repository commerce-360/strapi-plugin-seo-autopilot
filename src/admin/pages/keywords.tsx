import { MarketResearch } from "../../../strapi/admin/reports";
import {SearchRows} from "../../../strapi/admin/reports";
import {googleReport,ReportTrend} from "../../../strapi/admin/reports";
import { cost, CostLabel } from "../billing";
import { Button, InputGroup, Select } from "@cloudflare/kumo";
import { DownloadSimpleIcon, ListBulletsIcon, MagnifyingGlassIcon, PlusIcon, SparkleIcon, StarIcon, TrendUpIcon, TrophyIcon } from "@phosphor-icons/react";
import { useMemo, useState } from "react";
import { bucketAverage, change, periodStart, totals, windows } from "../../lib/dash";
import { day, number, pagePath, percent, position } from "../../lib/format";
import { BAND_LABELS, bandOf, countBands, INTENTS, type KeywordRow } from "../../lib/keywords";
import type { HistoryRow } from "../../types";
import type { Views } from "../../views";
import { openWriter, useView, type Run } from "../api";
import { Lines, Spark } from "../charts";
import { Delta, Drawer, Facts, Kpi, NoData, Pill, Section, TONES } from "../kit";
import { KEYWORD_COLUMNS, keywordAiLabel as aiLabel, keywordCells, keywordCtr as ctr } from "../keyword-columns";
import { useDash } from "../range";
import { useTableColumns } from "../table-columns";
import { Card, DataTable, Note, Page, PageLink, SelectTable, Source } from "../ui";

type Data = Views["rankings"];

export function Keywords() {
	const { data, error, busy, run } = useView("rankings");
	return (
		<Page
			range
			data={data}
			error={error}
		>
			{(data) => (
				<>
					<SearchRows reports={data.reports} kind="queries"/>
<MarketResearch pilot={data.pilot} view="rankings"/>
<Rankings data={data} busy={busy} run={run} />
					<Card title="Search intents">
						<DataTable
							columns={["Intent", "Keywords", "Clicks"]}
							empty="Refresh keywords to see what searchers are after."
							rows={data.intents.some((row) => row.keywords) ? data.intents.map((row) => ({
								key: row.intent,
								cells: [row.intent, number(row.keywords), number(row.clicks)],
							})) : []}
						/>
						<div><PageLink page="research">Filter by intent</PageLink></div>
					</Card>
				</>
			)}
		</Page>
	);
}

/** Shades of blue, best band darkest. */
const SHADES = ["#1d4ed8", "#3b82f6", "#60a5fa", "#93c5fd", "#bfdbfe"];

function monthly(history: HistoryRow[]): HistoryRow[] {
	const gsc = history.filter((r) => r.source === "gsc");
	return gsc.length >= 2 ? gsc : history.some((r) => r.source === "dfs") ? history.filter((r) => r.source === "dfs") : gsc;
}

function Rankings({ data, busy, run }: { data: Data; busy: string; run: Run }) {
	const { days, compare } = useDash();
	const [open, setOpen] = useState<KeywordRow | null>(null);
	const win = windows(data.daily, days);
	const report = googleReport(data.reports);
	const now = totals(win.current);
	const before = totals(win.previous);
	const months = monthly(data.history);
	const visibleMonths = months.filter((m) => m.month >= periodStart(days).slice(0, 7));
	const last = months.at(-1);
	const prior = months.at(-2);
	const rows = data.rows;
	const top10 = rows.filter((r) => bandOf(r.position) <= 1).length;
	const aiKnown = rows.filter((r) => r.features.length);
	const aiCited = rows.filter((r) => r.citedIn.includes("ai_overview")).length;
	const withCompare = compare && win.complete;

	return (
		<>
			<div className="sa-grid4">
				<Kpi
					tone="blue"
					icon={MagnifyingGlassIcon}
					label="Tracked keywords"
					value={rows.length ? number(rows.length) : "—"}
					delta={last && prior && compare ? <Delta value={change(last.keywords, prior.keywords)} /> : undefined}
					note={rows.length ? (data.gsc ? "Queries with impressions, Search Console" : "Ranked keywords, Treg") : "Sync Search Console or refresh keywords"}
					chart={<Spark values={visibleMonths.map((m) => m.keywords)} color={TONES.blue} name="Keywords" />}
				/>
				<Kpi
					tone="green"
					icon={TrendUpIcon}
					label="Average position"
					value={now.position ? position(now.position) : report?.position ? position(report.position) : "—"}
					delta={now.position && withCompare && before.position ? <Delta value={now.position - before.position} inverse digits={1} unit="" /> : undefined}
					note={!data.daily.length && report ? report.start+" – "+report.end : `Impression-weighted, last ${days} days`}
					chart={<Spark values={bucketAverage(win.current.map((r) => r.position))} color={TONES.green} name="Position" />}
				/>
				<Kpi
					tone="purple"
					icon={TrophyIcon}
					label="Keywords in top 10"
					value={rows.length ? number(top10) : "—"}
					delta={last && prior && compare ? <Delta value={change(last.bands[0] + last.bands[1], prior.bands[0] + prior.bands[1])} /> : undefined}
					chart={<Spark values={visibleMonths.map((m) => m.bands[0] + m.bands[1])} color={TONES.purple} name="Keywords" />}
				/>
				<Kpi
					tone="orange"
					icon={StarIcon}
					label="Keywords in AI Overview"
					value={aiKnown.length ? number(aiCited) : "—"}
					note={aiKnown.length ? `Cited, of ${number(aiKnown.length)} keywords with result data` : "Needs Treg keyword data"}
				/>
			</div>
			<div className="sa-split" style={{ gridTemplateColumns: "minmax(0, 40fr) minmax(0, 60fr)" }}>
				<Distribution rows={rows} />
				<Trend data={data} />
			</div>
			<KeywordTable data={data} busy={busy} run={run} onOpen={setOpen} />
			{open && <Detail row={open} data={data} busy={busy} run={run} onClose={() => setOpen(null)} onOpen={setOpen} />}
		</>
	);
}

function Distribution({ rows }: { rows: KeywordRow[] }) {
	const bands = countBands(rows.map((r) => r.position));
	const total = bands.reduce((a, b) => a + b, 0);
	return (
		<Section icon={ListBulletsIcon} title="Keyword position distribution">
			{total ? (
				<div className="sa-stack" style={{ gap: 14 }}>
					{BAND_LABELS.map((label, i) => (
						<div key={label} className="flex flex-col gap-1">
							<div className="flex items-center justify-between gap-2">
								<span>{label}</span>
								<span className="sa-num">
									<strong>{number(bands[i]!)}</strong> <span className="sa-muted">({percent(bands[i]! / total)})</span>
								</span>
							</div>
							<div className="sa-bar">
								<i style={{ width: `${(bands[i]! / Math.max(...bands)) * 100}%`, background: SHADES[i] }} />
							</div>
						</div>
					))}
					<span className="sa-muted">Keywords without a position are not listed.</span>
				</div>
			) : (
				<NoData>No ranked keywords yet.</NoData>
			)}
		</Section>
	);
}

function Trend({ data }: { data: Data }) {
	const { days, compare } = useDash();
	const [keyword, setKeyword] = useState("");
	const win = windows(data.daily, days);
	const chosen = data.tracked.find((t) => t.keyword === keyword);
	const start = periodStart(days);
	const checks = chosen?.history.filter((p) => p.date >= start) ?? [];
	const items = { "": "Whole site", ...Object.fromEntries(data.tracked.map((t) => [t.keyword, t.keyword])) };
	return (
		<Section
			icon={TrendUpIcon}
			title="Keyword performance trend"
			action={data.tracked.length ? <Select aria-label="Keyword" value={keyword} onValueChange={(v) => setKeyword(String(v))} items={items} /> : undefined}
		>
			{chosen ? (
				checks.filter((p) => p.position).length > 1 ? (
					<Lines
						x={checks.map((p) => p.date)}
						inverse
						minY={1}
						format={(v) => v.toFixed(0)}
						series={[{ name: chosen.keyword, color: TONES.blue, data: checks.map((p) => p.position), fill: true }]}
					/>
				) : (
					<NoData>Not enough daily checks in this period for “{chosen.keyword}”.</NoData>
				)
			) : data.daily.length ? (
				<>
					<Lines
						x={win.current.map((r) => r.date)}
						inverse
						minY={1}
						format={(v) => v.toFixed(1)}
						series={[
							{ name: "Average position", color: TONES.blue, data: win.current.map((r) => r.position || null), fill: true },
							...(compare && win.complete ? [{ name: "Previous period", color: TONES.blue, data: win.previous.map((r) => r.position || null), dashed: true }] : []),
						]}
					/>
					<span className="sa-muted">
						<Source>GSC</Source> Position 1 is at the top. Pick a tracked keyword to see its own daily history.
					</span>
				</>
			) : (
				googleReport(data.reports) ? <ReportTrend report={googleReport(data.reports)!} days={days} metric="position"/> : <NoData>No Search Console data yet.</NoData>
			)}
		</Section>
	);
}

const POSITIONS = { all: "All positions", "0": "Position 1–3", "1": "Position 4–10", "2": "Position 11–20", "3": "Position 21–50", "4": "Position 51+" };
const AI = { all: "AI Overview", yes: "Cites us", shown: "Shown, not us", no: "None" };

function csv(rows: KeywordRow[]): string {
	const head = ["Keyword", "Volume", "Difficulty", "Position", "Change", "Clicks", "Impressions", "CTR", "AI Overview", "Intent", "Page", "Source"];
	const cell = (v: unknown) => `"${String(v ?? "").replaceAll('"', '""')}"`;
	return [head, ...rows.map((r) => [r.keyword, r.volume, r.difficulty, r.position.toFixed(1), r.change?.toFixed(1), r.clicks, r.impressions, ctr(r)?.toFixed(4), aiLabel(r), r.intent, r.path, r.source])]
		.map((line) => line.map(cell).join(","))
		.join("\n");
}

function download(name: string, text: string) {
	const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
	const link = Object.assign(document.createElement("a"), { href: url, download: name });
	link.click();
	URL.revokeObjectURL(url);
}

function KeywordTable({ data, busy, run, onOpen }: { data: Data; busy: string; run: Run; onOpen: (row: KeywordRow) => void }) {
	const [text, setText] = useState("");
	const [band, setBand] = useState("all");
	const [ai, setAi] = useState("all");
	const [intent, setIntent] = useState("all");
	const columnControls = useTableColumns(KEYWORD_COLUMNS);
	const keyword = text.trim();
	const shown = useMemo(
		() =>
			data.rows.filter((r) => {
				if (text && !r.keyword.toLowerCase().includes(text.toLowerCase())) return false;
				if (band !== "all" && bandOf(r.position) !== Number(band)) return false;
				if (intent !== "all" && r.intent !== intent) return false;
				const state = aiLabel(r);
				return ai === "all" || (ai === "yes" && state === "Yes") || (ai === "shown" && state === "Shown") || (ai === "no" && state === "No");
			}),
		[data.rows, text, band, ai, intent],
	);
	const intents = { all: "All intents", ...Object.fromEntries(INTENTS.map((i) => [i, i])) };
	return (
		<Section
			icon={ListBulletsIcon}
			title="Keyword list"
			action={
				<div className="sa-toolbar">
					<span className="sa-muted">Google · {data.languageCode.toUpperCase()} · location {data.locationCode}</span>
					<Button size="sm" variant="secondary" icon={DownloadSimpleIcon} disabled={!shown.length} onClick={() => download("keywords.csv", csv(shown))}>
						Export CSV
					</Button>
					{columnControls.menu}
				</div>
			}
		>
			<div className="sa-toolbar">
				<div className="sa-grow">
					<InputGroup>
						<InputGroup.Input aria-label="Search keywords" placeholder="Search keywords…" value={text} onChange={(e) => setText(e.target.value)} />
						{keyword && (
							<InputGroup.Addon align="end">
								<InputGroup.Button
									type="button"
									size="sm"
									variant="primary"
									shape="square"
									icon={<CostLabel><PlusIcon className="inline-block" /></CostLabel>}
									aria-label="Track keyword daily"
									tooltip={cost.tracking}
									disabled={Boolean(busy)}
									loading={busy === "track_keyword:"}
									onClick={() => void run("track_keyword", { values: { keyword } })}
								/>
							</InputGroup.Addon>
						)}
					</InputGroup>
				</div>
				<Select aria-label="Position" value={band} onValueChange={(v) => setBand(String(v))} items={POSITIONS} />
				<Select aria-label="AI Overview" value={ai} onValueChange={(v) => setAi(String(v))} items={AI} />
				<Select aria-label="Intent" value={intent} onValueChange={(v) => setIntent(String(v))} items={intents} />
			</div>
			<SelectTable
				empty={data.rows.length ? "No keyword matches these filters." : "No keywords yet. Sync Search Console in Settings, or refresh keywords under Keyword research."}
				columns={KEYWORD_COLUMNS}
				columnControls={columnControls}
				rows={shown.map((r) => {
					const ai = aiLabel(r);
					const sort = [r.keyword, r.volume, r.difficulty, r.position, r.change, r.clicks ?? r.traffic, r.impressions, ctr(r), ai === "—" ? null : ai, r.source];
					const cells = keywordCells(r, <button type="button" className="sa-link" onClick={() => onOpen(r)}>{r.keyword}</button>);
					return {
						key: r.keyword,
						label: r.keyword,
						sort,
						cells,
					};
				})}
				actions={(keys) => (
					<>
						<Button
							title={cost.tracking}
							size="sm"
							variant="primary"
							loading={busy === "track_keyword:"}
							disabled={Boolean(busy)}
							onClick={() => void run("track_keyword", { values: { keywords: keys.join("\n") } })}
						>
							<CostLabel>Track {keys.length} daily</CostLabel>
						</Button>
						<Button size="sm" variant="secondary" onClick={() => download("keywords.csv", csv(shown.filter((r) => keys.includes(r.keyword))))}>
							Export selected
						</Button>
					</>
				)}
				size={20}
			/>
			<Note>
				Showing {number(shown.length)} of {number(data.rows.length)} keywords. Clicks, impressions, CTR and position are Search Console (28 days); volume, difficulty, intent and AI Overview are Treg.
				{data.syncedAt && ` Synced ${day(data.syncedAt)}.`}
				{data.refreshedAt && ` Keywords refreshed ${day(data.refreshedAt)}.`}
			</Note>
		</Section>
	);
}

function Detail({ row, data, busy, run, onClose, onOpen }: {
	row: KeywordRow;
	data: Data;
	busy: string;
	run: Run;
	onClose: () => void;
	onOpen: (row: KeywordRow) => void;
}) {
	const tracked = data.tracked.find((t) => t.keyword.toLowerCase() === row.keyword.toLowerCase());
	const words = new Set(row.keyword.toLowerCase().split(/\s+/).filter((w) => w.length > 2));
	const related = data.rows
		.filter((r) => r.keyword !== row.keyword && r.keyword.toLowerCase().split(/\s+/).some((w) => words.has(w)))
		.slice(0, 6);
	const competing = data.competing[row.keyword.toLowerCase()] ?? [];
	const { days } = useDash();
	const start = periodStart(days);
	const history = tracked?.history.filter((p) => p.position && p.date >= start) ?? [];
	return (
		<Drawer title={row.keyword} subtitle={<>Position {position(row.position)} · {row.source === "gsc" ? "Search Console" : "Treg"}</>} onClose={onClose}>
			<Facts
				items={[
					["Position", `${position(row.position)}${row.change ? ` (${row.change > 0 ? "+" : ""}${row.change.toFixed(1)})` : ""}`],
					["Search volume", row.volume === null ? "—" : number(row.volume)],
					["Difficulty", row.difficulty === null ? "—" : `${row.difficulty} / 100`],
					["Intent", row.intent ?? "—"],
					["Clicks", row.clicks === null ? "—" : number(row.clicks)],
					["Impressions", row.impressions === null ? "—" : number(row.impressions)],
					["CTR", ctr(row) === null ? "—" : percent(ctr(row)!)],
					["AI Overview", aiLabel(row) === "Yes" ? "Cites us" : aiLabel(row) === "Shown" ? "Shown, not us" : aiLabel(row) === "No" ? "None on this page" : "—"],
				]}
			/>
			<Section title="Ranking history">
				{history.length > 1 ? (
					<Lines x={history.map((p) => p.date)} inverse minY={1} height={200} format={(v) => v.toFixed(0)} series={[{ name: row.keyword, color: TONES.blue, data: history.map((p) => p.position), fill: true }]} />
				) : (
					<>
						<NoData>No daily ranking history in this period.</NoData>
						<div>
							<Button title={cost.tracking} size="sm" variant="secondary" loading={busy === "track_keyword:"} disabled={Boolean(busy)} onClick={() => void run("track_keyword", { values: { keyword: row.keyword } })}>
								<CostLabel>Track daily</CostLabel>
							</Button>
						</div>
					</>
				)}
			</Section>
			<Section title="Pages and result features">
				<div className="sa-stack" style={{ gap: 8 }}>
					<span className="sa-muted">Ranking page</span>
					<a className="text-kumo-link" href={row.path}>{pagePath(row.path) || row.path}</a>
					{competing.length > 1 && (
						<>
							<span className="sa-muted">Our other pages competing for it</span>
							{competing.slice(1).map((p) => <span key={p}>{p}</span>)}
						</>
					)}
					{row.features.length > 0 && (
						<div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
							{row.features.map((f) => (
								<Pill key={f} tone={row.citedIn.includes(f as "ai_overview") ? "green" : "gray"}>{f.replaceAll("_", " ")}</Pill>
							))}
						</div>
					)}
					<span className="sa-muted">Competing sites and the sources an AI Overview cites are not stored per keyword. Use Keyword research for a live look.</span>
				</div>
			</Section>
			{related.length > 0 && (
				<Section icon={SparkleIcon} tone="purple" title="Related keywords">
					<ul className="sa-list">
						{related.map((r) => (
							<li key={r.keyword}>
								<div className="sa-grow">
									<button type="button" className="sa-link" onClick={() => onOpen(r)}>{r.keyword}</button>
								</div>
								<span className="sa-muted">{position(r.position)}</span>
							</li>
						))}
					</ul>
				</Section>
			)}
			<div>
				<Button variant="primary" onClick={() => openWriter({ keyword: row.keyword })}>Write about it</Button>
			</div>
		</Drawer>
	);
}
