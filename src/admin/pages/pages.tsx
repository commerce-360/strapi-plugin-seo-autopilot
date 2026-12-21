import {SearchRows} from "../../../strapi/admin/reports";
import {googleReport,ReportTrend} from "../../../strapi/admin/reports";
import { Button, DropdownMenu, Input, Select } from "@cloudflare/kumo";
import { KeywordLabel } from "../keyword-status";
import { ArrowSquareOutIcon, FileTextIcon, GlobeIcon, MagnifyingGlassIcon, SparkleIcon, TrendUpIcon } from "@phosphor-icons/react";
import { useMemo, useState } from "react";
import { bucket, change, totals, windows } from "../../lib/dash";
import { compact, day, ISSUE_LABELS, number, percent, position } from "../../lib/format";
import type { PageRow, Views } from "../../views";
import { contentHref, openWriter, useView } from "../api";
import { Lines, Spark } from "../charts";
import { Delta, Drawer, Facts, Kpi, NoData, Pill, Section, TONES } from "../kit";
import { useDash } from "../range";
import { useTableColumns } from "../table-columns";
import { DataTable, Note, Page, PageLink, SelectTable, Source } from "../ui";
import type { PagePerformanceProps, SitePagesProps } from "./pages-types";

type Data = Views["sitePages"];

const PAGE_COLUMNS = ["Page", "Clicks", "Impressions", "CTR", "Avg. position", "Keywords", "AI citations", "Status"];
const RANKING_KEYWORD_COLUMNS = ["Keyword", "Position", "Clicks"];

export function Pages() {
	const { data, error, busy, run } = useView("sitePages");
	return (
		<Page range data={data} error={error}>
			{(data) => <Site data={data} busy={busy} run={run} />}
		</Page>
	);
}

function Site({ data, busy, run }: SitePagesProps) {
	const { days, compare } = useDash();
	const [open, setOpen] = useState<PageRow | null>(null);
	const win = windows(data.daily, days);
	const report = googleReport(data.reports);
	const now = totals(win.current);
	const before = totals(win.previous);
	const withCompare = compare && win.complete;
	const cited = data.pages.filter((p) => p.aiCitations > 0).length;
	const checked = data.indexed.yes + data.indexed.no;
	const hasSearch = data.daily.length > 0;
	return (
		<>
			<SearchRows reports={data.reports} kind="pages"/>
<div className="sa-grid4">
				<Kpi
					tone="blue"
					icon={FileTextIcon}
					label="Indexed pages"
					value={checked ? number(data.indexed.yes) : "—"}
					note={checked ? `${data.indexed.no} not indexed, ${data.indexed.pending} not inspected yet` : "Inspect pages on the Audit page"}
				/>
				<Kpi
					tone="green"
					icon={MagnifyingGlassIcon}
					label="Total organic clicks"
					value={hasSearch ? compact(now.clicks) : report?.clicks != null ? compact(report.clicks) : "—"}
					delta={hasSearch && withCompare ? <Delta value={change(now.clicks, before.clicks)} /> : undefined}
					note={!hasSearch && report ? report.start+" – "+report.end : `Last ${days} days`}
					chart={<Spark values={bucket(win.current.map((r) => r.clicks))} color={TONES.green} name="Clicks" />}
				/>
				<Kpi
					tone="purple"
					icon={TrendUpIcon}
					label="Total impressions"
					value={hasSearch ? compact(now.impressions) : report?.impressions != null ? compact(report.impressions) : "—"}
					delta={hasSearch && withCompare ? <Delta value={change(now.impressions, before.impressions)} /> : undefined}
					note={!hasSearch && report ? report.start+" – "+report.end : `Last ${days} days`}
					chart={<Spark values={bucket(win.current.map((r) => r.impressions))} color={TONES.purple} name="Impressions" />}
				/>
				<Kpi
					tone="orange"
					icon={SparkleIcon}
					label="Pages with AI citations"
					value={data.pages.some((p) => p.keywords) && data.pages.some((p) => p.aiCitations) ? number(cited) : "—"}
					note="Pages with a keyword whose AI Overview cites us (Treg)"
				/>
			</div>
			<Trend data={data} />
			<PageTable data={data} busy={busy} run={run} onOpen={setOpen} />
			{open && <Detail page={open} onClose={() => setOpen(null)} />}
		</>
	);
}

function Trend({ data }: { data: Data }) {
	const { days, compare } = useDash();
	const [metric, setMetric] = useState<"clicks" | "impressions">("clicks");
	const win = windows(data.daily, days);
	return (
		<Section
			icon={TrendUpIcon}
			title="Organic performance"
			action={<Select aria-label="Metric" value={metric} onValueChange={(v) => setMetric(v as typeof metric)} items={{ clicks: "Clicks", impressions: "Impressions" }} />}
		>
			{data.daily.length ? (
				<>
					<Lines
						x={win.current.map((r) => r.date)}
						format={number}
						series={[
							{ name: metric === "clicks" ? "Clicks" : "Impressions", color: TONES.blue, data: win.current.map((r) => r[metric]), fill: true },
							...(compare && win.complete ? [{ name: "Previous period", color: TONES.blue, data: win.previous.map((r) => r[metric]), dashed: true }] : []),
						]}
					/>
					<span className="sa-muted"><Source>GSC</Source> Measured per day{data.syncedAt && `, synced ${day(data.syncedAt)}`}.</span>
				</>
			) : (
				googleReport(data.reports) ? <ReportTrend report={googleReport(data.reports)!} days={days} metric={metric}/> : <NoData>No Search Console data yet. Connect it in <PageLink page="settings">Settings</PageLink>.</NoData>
			)}
		</Section>
	);
}

const healthy = (p: PageRow) => !p.issues.some((i) => i.severity === "error") && p.status !== "Decaying" && p.index?.indexed !== false;

function PageTable({ data, busy, run, onOpen }: PagePerformanceProps) {
	const [text, setText] = useState("");
	const [type, setType] = useState("all");
	const columnControls = useTableColumns(PAGE_COLUMNS, {
		leadingItems: (
			<DropdownMenu.Item disabled={Boolean(busy)} onClick={() => void run("onpage_run")}>
				{busy === "onpage_run:" ? "Running audit…" : data.audited ? "Run audit again" : "Run audit"}
			</DropdownMenu.Item>
		),
	});
	const types = [...new Set(data.pages.map((p) => p.type))];
	const shown = useMemo(
		() => data.pages.filter((p) => (type === "all" || p.type === type) && (!text || `${p.path} ${p.title}`.toLowerCase().includes(text.toLowerCase()))),
		[data.pages, text, type],
	);
	return (
		<Section
			icon={GlobeIcon}
			title="Page performance"
			action={
				<div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
					<Input size="sm" className="w-40 min-w-0" aria-label="Search pages" placeholder="Search by URL or title…" value={text} onChange={(e) => setText(e.target.value)} />
					<Select size="sm" aria-label="Page type" value={type} onValueChange={(v) => setType(String(v))} items={{ all: "All page types", ...Object.fromEntries(types.map((t) => [t, t])) }} />
					{columnControls.menu}
				</div>
			}
		>
			<SelectTable
				empty={data.pages.length ? "No page matches." : "No published pages or search results for this website yet."}
				columns={PAGE_COLUMNS}
				columnControls={columnControls}
				rows={shown.map((p) => ({
					key: p.path,
					label: p.path,
					sort: [p.title, p.clicks, p.impressions, p.ctr, p.position, p.keywords, p.aiCitations, healthy(p) ? 1 : 0],
					cells: [
						<div>
							<button type="button" className="sa-link" onClick={() => onOpen(p)}>{p.title}</button>
							<div className="sa-muted">{p.path}</div>
						</div>,
						p.measured ? compact(p.clicks) : "—",
						p.measured ? compact(p.impressions) : "—",
						p.measured ? percent(p.ctr) : "—",
						p.measured ? position(p.position) : "—",
						p.keywords || "—",
						p.aiCitations || "—",
						healthy(p) ? (p.index || p.measured ? <Pill tone="green">Healthy</Pill> : <Pill tone="gray">Unmeasured</Pill>) : <Pill tone="orange">Needs attention</Pill>,
					],
				}))}
				actions={(keys) => <Note>{keys.length} selected. Open a page for its recommendations.</Note>}
				size={20}
			/>
			<Note>Search Console compares two 28-day periods. A dash means no measurement was available. Status looks at audit errors, falling traffic and Google's index state.</Note>
		</Section>
	);
}

function Detail({ page, onClose }: { page: PageRow; onClose: () => void }) {
	const keywordColumns = useTableColumns(RANKING_KEYWORD_COLUMNS, { narrow: true });
	const fix = page.issues.filter((i) => i.level === "onpage");
	return (
		<Drawer title={page.title} subtitle={page.path} onClose={onClose}>
			<div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
				<a className="text-kumo-link" href={page.url} target="_blank" rel="noreferrer">
					<Button size="sm" variant="secondary" icon={ArrowSquareOutIcon}>Open page</Button>
				</a>
				{page.entry && (
					<a href={contentHref(page.entry.collection, page.entry.id)}>
						<Button size="sm" variant="secondary">Edit</Button>
					</a>
				)}
			</div>
			<Facts
				items={[
					["Clicks", !page.measured ? "—" : `${number(page.clicks)}${page.change !== null ? ` (${page.change > 0 ? "+" : ""}${page.change}%)` : ""}`],
					["Impressions", page.measured ? number(page.impressions) : "—"],
					["CTR", page.measured ? percent(page.ctr) : "—"],
					["Avg. position", page.measured ? position(page.position) : "—"],
					["Indexing", page.index ? (page.index.indexed ? "Indexed" : page.index.coverage || "Not indexed") : "Not inspected"],
					["Last crawl", page.index?.lastCrawl ? day(page.index.lastCrawl) : "—"],
				]}
			/>
			<Section title="Ranking keywords" action={keywordColumns.menu}>
				<DataTable
					empty="No queries for this page."
					columns={RANKING_KEYWORD_COLUMNS}
					columnControls={keywordColumns}
					rows={page.queries.slice(0, 10).map((q) => ({ key: q.query, cells: [<KeywordLabel keyword={q.query} />, position(q.position), number(q.clicks)] }))}
				/>
			</Section>
			<Section icon={SparkleIcon} tone="purple" title="AEO visibility">
				<Facts items={[["AI Overview citations", page.aiCitations ? `${page.aiCitations} keyword${page.aiCitations === 1 ? "" : "s"}` : "—"], ["Keywords known", page.keywords || "—"]]} />
				<span className="sa-muted">Which AI platforms quote the page is not reported per page. See AI visibility for the questions checked.</span>
			</Section>
			<Section title="Technical SEO">
				<Facts
					items={[
						["Title tag", page.seoTitle || "—"],
						["Meta description", page.description ? `${page.description.length} characters` : page.entry ? "Missing" : "—"],
						["Words", page.words === undefined ? "—" : number(page.words)],
						["Internal links out", page.internalLinks ?? "—"],
						["Headings", page.headings ? `${page.headings.filter((h) => h.level === 2).length} H2, ${page.headings.filter((h) => h.level === 3).length} H3` : "—"],
					]}
				/>
				{fix.length ? (
					<ul className="sa-list">
						{fix.map((i) => (
							<li key={i.type + i.detail}>
								<Pill tone={i.severity === "error" ? "red" : "orange"}>{i.severity}</Pill>
								<div className="sa-grow">{ISSUE_LABELS[i.type] ?? i.type}{i.detail && <span className="sa-muted"> · {i.detail}</span>}</div>
							</li>
						))}
					</ul>
				) : (
					<span className="sa-muted">{page.entry ? "No on-page issues found." : "Run the audit to check on-page SEO for this page."}</span>
				)}
			</Section>
			<Section title="Recommendations">
				{page.recommendations.length ? (
					<ul className="sa-list">
						{page.recommendations.map((r) => (
							<li key={r.title + r.detail}>
								<div className="sa-grow">
									<div className="sa-title">{r.title}</div>
									<div className="sa-muted">{r.detail}</div>
								</div>
							</li>
						))}
					</ul>
				) : (
					<span className="sa-muted">No recommendation for this page.</span>
				)}
				{page.topQuery && (
					<div>
						<Button size="sm" variant="secondary" onClick={() => openWriter({ keyword: page.topQuery, refresh: page.entry ? `${page.entry.collection}:${page.entry.id}` : undefined })}>
							{page.entry ? "Refresh with Writer" : "Write about it"}
						</Button>
					</div>
				)}
			</Section>
		</Drawer>
	);
}
