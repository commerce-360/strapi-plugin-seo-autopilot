import {Reports} from "../../../strapi/admin/reports";
import {googleReport} from "../../../strapi/admin/reports";
import { cost, CostLabel } from "../billing";
import { KeywordLabel } from "../keyword-status";
import { Badge, Button, Tabs } from "@cloudflare/kumo";
import { Fragment, useState } from "react";
import { hasPreviousPeriod } from "../../lib/dash";
import { compact, day, number, pagePath, percent, position, signed } from "../../lib/format";
import { kpis as totals } from "../../services/kpis";
import type { TrackedPost } from "../../types";
import type { Views } from "../../views";
import { contentHref, useLiveUsers, useView, type Run } from "../api";
import { Boxes, type Box } from "../boxes";
import { TrafficChart, TrendChart, type Metric } from "../charts";
import { useDash } from "../range";
import { useTableColumns } from "../table-columns";
import { ActionButton, BarButton, Card, Count, DataTable, Empty, Hint, Note, Page, Stat, TextLink, useHashTab } from "../ui";
import { indexErrorMessage } from "./performance-utils";

const TABS = [
	{ value: "pages", label: "Pages" },
	{ value: "queries", label: "Queries" },
	{ value: "conversions", label: "Conversions" },
	{ value: "index", label: "Index status" },
] as const;

const TABLE_COLUMNS = {
	pages: ["Page", "Clicks", "Impressions", "CTR", "Position", "Change", "Status", "Top query", "Action"],
	queries: ["Query", "Best page", "Position", "Clicks", "CTR", "Cannibalization"],
	conversions: ["Landing page", "Organic sessions", "Engagement rate", "Key events", "Click change"],
	index: ["Post", "Status", "Google canonical", "Last crawl", "Action"],
};

interface Props {
	data: Views["performance"];
	busy: string;
	run: Run;
	columnControls: ReturnType<typeof useTableColumns>;
}

/** A gain is green with a plus, a loss red with a minus. */
function Delta({ diff, digits = 0, unit = "" }: { diff: number; digits?: number; unit?: string }) {
	// Judged after rounding, so a change shown as zero stays neutral.
	const shown = Number(diff.toFixed(digits));
	const color = shown === 0 ? "" : shown > 0 ? "text-kumo-success" : "text-kumo-danger";
	const text = (value: string) => `${shown > 0 ? "+" : ""}${value}${unit}`;
	const exact = text(digits ? shown.toFixed(digits) : number(shown));
	const short = digits ? exact : text(compact(shown));
	return <span className={`font-medium ${color}`}>{short === exact ? exact : <Hint text={exact}>{short}</Hint>}</span>;
}

/** A box's change in percent, with the earlier total under it. Neither without that total. */
const compared = (current: number, previous: number) =>
	previous
		? {
				change: <Delta diff={((current - previous) / previous) * 100} unit="%" />,
				note: (
					<>
						Previous: <Count value={previous} />
					</>
				),
			}
		: {};

export function Performance() {
	const { data, error, busy, run } = useView("performance");
	const [tab, setTab] = useHashTab(TABS);
	const pageColumns = useTableColumns(TABLE_COLUMNS.pages);
	const queryColumns = useTableColumns(TABLE_COLUMNS.queries);
	const conversionColumns = useTableColumns(TABLE_COLUMNS.conversions);
	const indexColumns = useTableColumns(TABLE_COLUMNS.index);
	const columnControls = { pages: pageColumns, queries: queryColumns, conversions: conversionColumns, index: indexColumns }[tab];
	const [openPage, setOpenPage] = useState("");
	const { days, compare } = useDash();
	// Without Search Console the button refreshes the billed estimate instead.
	const source = data?.gsc ? "sync_now" : "overview_refresh";
	const sync = async () => {
		await run(source);
		if (data?.ga4) await run("ga4_now");
	};
	return (
		<Page
			range
			subtitle={data?.syncedAt ? `GSC synced ${day(data.syncedAt)}` : undefined}
			actions={
				data && (
					<BarButton
						title={data.gsc ? "Sync Search Console" : cost.estimate}
						loading={busy === `${source}:` || busy === "ga4_now:"}
						disabled={Boolean(busy)}
						onClick={() => void sync()}
					>
						{data.gsc ? "Sync" : <CostLabel>Refresh</CostLabel>}
					</BarButton>
				)
			}
			data={data}
			error={error}
		>
			{(data) => {
				const props = { data, busy, run, columnControls };
				const hasRows = {
					pages: data.pages.length > 0,
					queries: data.queries.length > 0,
					conversions: data.landingMetrics ? data.landingMetrics.length>0 : data.pages.some((page) => page.ga4),
					index: data.gsc && data.posts.length > 0,
				}[tab];
				const selected = tab === "pages" ? data.pages.find((page) => page.path === openPage) : undefined;
				return (
					<>
						<Reports reports={data.reports}/>
<Analytics data={data} days={days} compare={compare} />
						<Card>
							<div className="flex min-w-0 items-center justify-between gap-2">
								<Tabs
									className="w-fit min-w-0"
									value={tab}
									onValueChange={(value) => {
										setTab(value);
										setOpenPage("");
									}}
									tabs={[...TABS]}
								/>
								{hasRows && columnControls.menu && <div className="shrink-0">{columnControls.menu}</div>}
							</div>
							{tab === "pages" && <Pages {...props} open={openPage} setOpen={setOpenPage} />}
							{tab === "queries" && <Queries {...props} />}
							{tab === "conversions" && <Conversions {...props} />}
							{tab === "index" && <IndexStatus {...props} />}
						</Card>
						{selected && (
							<Card title={`Queries for ${selected.path}`}>
								<DataTable
									empty="Google reports no queries for this page."
									columns={["Query", "Clicks", "Impressions", "Position"]}
									rows={selected.queries.map((q) => ({ key: q.query, cells: [<KeywordLabel keyword={q.query} />, number(q.clicks), number(q.impressions), position(q.position)] }))}
								/>
							</Card>
						)}
					</>
				);
			}}
		</Page>
	);
}

function LiveUsers({ users, error }: ReturnType<typeof useLiveUsers>) {
	return (
		<Hint text={error || "Users active in the last 30 minutes"}>
			<span className={`text-sm ${error ? "text-kumo-danger" : "text-kumo-subtle"}`}>
				<span className={error ? undefined : "text-kumo-success"}>●</span>{" "}
				<span className="text-base font-semibold text-kumo-default">{users === null ? "—" : number(users)}</span>
				<span className="hidden sm:inline"> live</span>
			</span>
		</Hint>
	);
}

/** The number boxes in their default order. A box without a source of data is left out. */
function numberBoxes(data: Views["performance"], days: number, compare: boolean, live: ReturnType<typeof useLiveUsers>): Box[] {
	const { views, domain } = data;
	const kpis = totals(data.daily, days);
	const latest = domain?.history.at(-1);
	const canCompare = compare && hasPreviousPeriod(data.daily, days);
	const compareViews = compare && hasPreviousPeriod(views ?? [], days);
	const boxes: Box[] = [];
	const add = (id: string, node: Box["node"]) => boxes.push({ id, node });
	if (data.ga4) {
		// Page views add up over days, so any range is summed here.
		const end = Date.parse(`${views?.at(-1)?.date}T00:00:00Z`);
		/** Views from `from` to `to` days before the newest day, both included. */
		const sum = (from: number, to: number) =>
			(views ?? []).reduce((total, row) => {
				const ago = Math.round((end - Date.parse(`${row.date}T00:00:00Z`)) / 86_400_000);
				return ago <= from && ago >= to ? total + row.views : total;
			}, 0);
		const current = sum(days - 1, 0);
		boxes.push({
			id: "views",
			wide: true,
			node: (
				<Stat
					label="Page views"
					value={views ? <Count value={current} /> : "—"}
					{...(compareViews ? compared(current, sum(2 * days - 1, days)) : views ? {} : { note: "Click Sync to load" })}
					side={data.analyticsWorker?undefined:<LiveUsers {...live} />}
					chart={views && <TrendChart daily={views} metric="views" days={days} compare={compareViews} />}
				/>
			),
		});
	}
	if (kpis) {
		const { current, previous } = kpis;
		const trend = (metric: Metric) => <TrendChart daily={data.daily} metric={metric} days={days} compare={canCompare} />;
		add("clicks", <Stat label="Clicks" value={<Count value={current.clicks} />} {...(canCompare && compared(current.clicks, previous.clicks))} chart={trend("clicks")} />);
		add(
			"impressions",
			<Stat label="Impressions" value={<Count value={current.impressions} />} {...(canCompare && compared(current.impressions, previous.impressions))} chart={trend("impressions")} />,
		);
		add(
			"ctr",
			<Stat
				label="CTR"
				value={percent(current.ctr)}
				change={canCompare && previous.ctr > 0 && <Delta diff={(current.ctr - previous.ctr) * 100} digits={1} unit=" pts" />}
				note={canCompare ? `Previous: ${percent(previous.ctr)}` : undefined}
				chart={trend("ctr")}
			/>,
		);
		add(
			"position",
			<Stat
				label="Average position"
				value={position(current.position)}
				// Places gained: a smaller position is better.
				change={canCompare && current.position > 0 && previous.position > 0 && <Delta diff={previous.position - current.position} digits={1} />}
				note={canCompare ? `Previous: ${position(previous.position)}` : undefined}
				chart={trend("position")}
			/>,
		);
	} else if (googleReport(data.reports)) {
		const report = googleReport(data.reports)!;
		const note = report.start+" – "+report.end;
		if(report.clicks != null) add("clicks",<Stat label="Clicks" value={<Count value={report.clicks}/>} note={note}/>);
		if(report.impressions != null) add("impressions",<Stat label="Impressions" value={<Count value={report.impressions}/>} note={note}/>);
		if(report.ctr != null) add("ctr",<Stat label="CTR" value={percent(report.ctr)} note={note}/>);
		if(report.position != null) add("position",<Stat label="Average position" value={position(report.position)} note={note}/>);
	} else if (latest) {
		add(
			"traffic",
			<Stat
				label="Organic traffic / month (estimate)"
				value={<Count value={latest.traffic} />}
				note={data.gsc ? "Click Sync for real data" : "Treg estimate. Connect Search Console for measured data."}
			/>,
		);
		add("keywords", <Stat label="Organic keywords" value={<Count value={latest.keywords} />} />);
		add("value", <Stat label="Estimated value" value={<Count value={latest.value} prefix="$" />} />);
	}
	return boxes;
}

function Analytics({ data, days, compare }: { data: Views["performance"]; days: number; compare: boolean }) {
	const boxes = numberBoxes(data, days, compare, useLiveUsers(data.ga4 && !data.analyticsWorker));
	return (
		<>
			{boxes.length ? <Boxes boxes={boxes} /> : <Note>No numbers yet. Connect your data in Settings, then sync.</Note>}
			{!data.daily.length && data.domain && (
				<Card title="Estimated traffic">
					<TrafficChart domains={[{ name: "You", history: data.domain.history }]} />
				</Card>
			)}
		</>
	);
}

const noData = (gsc: boolean) =>
	gsc ? "No data yet. Click Sync." : "Connect Search Console in Settings to see this.";

function Pages({ data: { pages, posts, gsc }, busy, run, open, setOpen, columnControls }: Props & { open: string; setOpen: (path: string) => void }) {
	const byPath = new Map(posts.map((p) => [pagePath(p.data.url), p]));
	return (
		<DataTable
			empty={noData(gsc)}
			columns={TABLE_COLUMNS.pages}
			columnControls={columnControls}
			rows={pages.map((page) => {
				const post = byPath.get(page.path);
				return {
					key: page.path,
					cells: [
						<TextLink href={page.url}>{page.path}</TextLink>,
						number(page.clicks),
						number(page.impressions),
						percent(page.ctr),
						position(page.position),
						page.change === null ? "—" : `${signed(page.change)}%`,
						<Badge variant={page.status === "Decaying" ? "error" : page.status === "Rising" ? "success" : "secondary"}>{page.status}</Badge>,
						page.topQuery || "—",
						<div className="flex gap-2">
							<Button size="sm" variant="secondary" onClick={() => setOpen(open === page.path ? "" : page.path)}>
								{open === page.path ? "Hide" : "Queries"}
							</Button>
							{post?.data.keyword && page.status === "Decaying" && (
								<ActionButton id="audit" value={post.id} busy={busy} run={run}>Refresh audit</ActionButton>
							)}
						</div>,
					],
				};
			})}
		/>
	);
}

function Queries({ data: { queries, gsc }, columnControls }: Props) {
	return (
		<DataTable
			empty={noData(gsc)}
			columns={TABLE_COLUMNS.queries}
			columnControls={columnControls}
			rows={queries.map((q) => ({
				key: q.query,
				cells: [
					<KeywordLabel keyword={q.query} />,
					q.bestPath,
					position(q.position),
					number(q.clicks),
					percent(q.ctr),
					q.competing.length ? (
						<div className="flex flex-col gap-1">
							<Badge variant="error">Split</Badge>
							<Note>Also {q.competing.join(", ")}</Note>
						</div>
					) : "—",
				],
			}))}
		/>
	);
}

function Conversions({ data: { pages, ga4, landingMetrics }, columnControls }: Props) {
	const changes = new Map(pages.map(p=>[p.path,p.change]));
	const measured = landingMetrics?.map(r=>({path:r.path,ga4:r,change:changes.get(r.path)??null}));
	const rows = (measured ?? pages.filter((p) => p.ga4)).sort((a, b) => b.ga4!.keyEvents - a.ga4!.keyEvents || b.ga4!.sessions - a.ga4!.sessions);
	return (
		<>
			<DataTable
				empty={ga4 ? "No GA4 data yet. Click Sync." : "Optional: add a GA4 property ID in Settings."}
				columns={TABLE_COLUMNS.conversions}
				columnControls={columnControls}
				rows={rows.map((p) => ({
					key: p.path,
					cells: [p.path, number(p.ga4!.sessions), percent(p.ga4!.engagementRate), number(p.ga4!.keyEvents), p.change === null ? "—" : `${signed(p.change)}%`],
				}))}
			/>
			<Note>Sorted by key events: refresh work on the pages at the top is worth the most.</Note>
		</>
	);
}

function IndexStatus({ data: { posts, gsc, worker }, busy, run, columnControls }: Props) {
	// Problems first, then not yet inspected.
	const order = (post: TrackedPost) => (post.index ? (post.index.indexed ? 2 : 0) : 1);
	const sorted = [...posts].sort((a, b) => order(a.data) - order(b.data));
	if (!gsc) return <Empty>Connect Search Console in Settings to inspect URLs.</Empty>;
	return (
		<>
			<DataTable
				empty="No published posts yet."
				columns={TABLE_COLUMNS.index}
				columnControls={columnControls}
				rows={sorted.map(({ id, data }) => ({
					key: id,
					cells: [
						<Fragment>
							<TextLink href={contentHref(data.collection, data.entryId)}>{data.title}</TextLink>
							{data.lastError && !data.index && <Note>{indexErrorMessage(data.lastError)}</Note>}
						</Fragment>,
						data.index ? <Badge variant={data.index.indexed ? "success" : "error"}>{data.index.coverage || (data.index.indexed ? "Indexed" : "Not indexed")}</Badge> : "Not checked",
						!data.index?.googleCanonical ? "—" : pagePath(data.index.googleCanonical) === pagePath(data.url) ? "This page" : data.index.googleCanonical,
						data.index?.lastCrawl ? day(data.index.lastCrawl) : "—",
						<ActionButton id="inspect" value={id} busy={busy} run={run}>{worker ? "Reload report" : "Inspect"}</ActionButton>,
					],
				}))}
			/>
			<Note>{worker ? "Reload uses the latest stored inspection. The search worker schedules new checks." : "Runs on publish and weekly, up to 50 URLs a day."}</Note>
		</>
	);
}
