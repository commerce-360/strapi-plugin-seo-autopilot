import { Badge, Button, Select, Tabs } from "@cloudflare/kumo";
import { Fragment, useState } from "react";
import { compact, day, number, pagePath, percent, position, signed } from "../../lib/format";
import { BAND_LABELS } from "../../lib/keywords";
import { kpis as totals } from "../../services/kpis";
import type { PageSnapshot, TrackedPost } from "../../types";
import type { Views } from "../../views";
import { contentHref, useLiveUsers, useView, type Run } from "../api";
import { Boxes, type Box } from "../boxes";
import { TrafficChart, TrendChart, type Metric } from "../charts";
import { ActionButton, BarButton, Card, Count, DataTable, Empty, Hint, Note, Page, Stat, TaskNote, TextLink, useHashTab } from "../ui";

const TABS = [
	{ value: "pages", label: "Pages" },
	{ value: "queries", label: "Queries" },
	{ value: "conversions", label: "Conversions" },
	{ value: "index", label: "Index status" },
	{ value: "guidelines", label: "Learned guidelines" },
];

interface Props {
	data: Views["performance"];
	busy: string;
	run: Run;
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

const RANGES: Record<string, string> = { "7": "7 days", "28": "28 days", "90": "3 months", "180": "6 months" };
const RANGE_KEY = "seo-autopilot:range";

/** The number of days the boxes cover, remembered in this browser. */
function useRange() {
	const [days, setDays] = useState(() => {
		try {
			const saved = localStorage.getItem(RANGE_KEY) ?? "";
			return Object.hasOwn(RANGES, saved) ? Number(saved) : 28;
		} catch {
			return 28;
		}
	});
	const choose = (value: string) => {
		setDays(Number(value));
		try {
			localStorage.setItem(RANGE_KEY, value);
		} catch {
			// Storage can be blocked; the choice then lasts until the page is left.
		}
	};
	return [days, choose] as const;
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
	const [days, setDays] = useRange();
	// Without Search Console the button refreshes the billed estimate instead.
	const source = data?.gsc ? "sync_now" : "overview_refresh";
	const sync = async () => {
		await run(source);
		if (data?.ga4) await run("ga4_now");
	};
	return (
		<Page
			subtitle={data?.syncedAt ? `Search Console, synced ${day(data.syncedAt)}. Tables compare the last 28 days with the 28 before.` : undefined}
			actions={
				data && (
					<>
						<Select
							aria-label="Date range"
							value={String(days)}
							onValueChange={(value) => setDays(String(value))}
							items={RANGES}
						/>
						<BarButton
							title={data.gsc ? "Sync Search Console" : "Refresh estimate (billed)"}
							loading={busy === `${source}:` || busy === "ga4_now:"}
							disabled={Boolean(busy)}
							onClick={() => void sync()}
						>
							{data.gsc ? "Sync" : "Refresh"}
						</BarButton>
					</>
				)
			}
			data={data}
			error={error}
		>
			{(data) => {
				const props = { data, busy, run };
				return (
					<>
						<TaskNote label="Search Console sync" status={data.tasks.sync} />
						<Analytics data={data} days={days} />
						<Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)} tabs={[...TABS]} />
						{tab === "pages" && <Pages {...props} />}
						{tab === "queries" && <Queries {...props} />}
						{tab === "conversions" && <Conversions {...props} />}
						{tab === "index" && <IndexStatus {...props} />}
						{tab === "guidelines" && <Guidelines {...props} />}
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
function numberBoxes(data: Views["performance"], days: number, live: ReturnType<typeof useLiveUsers>): Box[] {
	const { views, domain } = data;
	const kpis = totals(data.daily, days);
	const latest = domain?.history.at(-1);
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
					{...(views ? compared(current, sum(2 * days - 1, days)) : { note: "Click Sync to load" })}
					side={<LiveUsers {...live} />}
					chart={views && <TrendChart daily={views} metric="views" days={days} />}
				/>
			),
		});
	}
	if (kpis) {
		const { current, previous } = kpis;
		const trend = (metric: Metric) => <TrendChart daily={data.daily} metric={metric} days={days} />;
		add("clicks", <Stat label="Clicks" value={<Count value={current.clicks} />} {...compared(current.clicks, previous.clicks)} chart={trend("clicks")} />);
		add(
			"impressions",
			<Stat label="Impressions" value={<Count value={current.impressions} />} {...compared(current.impressions, previous.impressions)} chart={trend("impressions")} />,
		);
		add(
			"ctr",
			<Stat
				label="CTR"
				value={percent(current.ctr)}
				change={previous.ctr > 0 && <Delta diff={(current.ctr - previous.ctr) * 100} digits={1} unit=" pts" />}
				note={`Previous: ${percent(previous.ctr)}`}
				chart={trend("ctr")}
			/>,
		);
		add(
			"position",
			<Stat
				label="Average position"
				value={position(current.position)}
				// Places gained: a smaller position is better.
				change={current.position > 0 && previous.position > 0 && <Delta diff={previous.position - current.position} digits={1} />}
				note={`Previous: ${position(previous.position)}`}
				chart={trend("position")}
			/>,
		);
	} else if (latest) {
		add(
			"traffic",
			<Stat
				label="Organic traffic / month (estimate)"
				value={<Count value={latest.traffic} />}
				note={data.gsc ? "Click Sync for real data" : "DataForSEO. Connect Search Console for real data."}
			/>,
		);
		add("keywords", <Stat label="Organic keywords" value={<Count value={latest.keywords} />} />);
		add("value", <Stat label="Estimated value" value={<Count value={latest.value} prefix="$" />} />);
	}
	if (data.bands.some((count) => count > 0)) {
		add(
			"queries",
			<Stat
				label="Queries by position"
				value={
					<span className="flex flex-col gap-1 text-sm font-normal">
						{data.bands.map((count, i) => (
							<span key={BAND_LABELS[i]} className="flex justify-between gap-4">
								<span className="text-kumo-subtle">{BAND_LABELS[i]}</span>
								<span className="font-semibold">
									<Count value={count} />
								</span>
							</span>
						))}
					</span>
				}
			/>,
		);
	}
	return boxes;
}

function Analytics({ data, days }: { data: Views["performance"]; days: number }) {
	const boxes = numberBoxes(data, days, useLiveUsers(data.ga4));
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

function Pages({ data: { pages, posts, gsc }, busy, run }: Props) {
	const [open, setOpen] = useState("");
	const byPath = new Map(posts.map((p) => [pagePath(p.data.url), p]));
	const selected: PageSnapshot | undefined = pages.find((p) => p.path === open);
	return (
		<>
			<Card>
				<DataTable
					empty={noData(gsc)}
					columns={["Page", "Clicks", "Impressions", "CTR", "Position", "Change", "Status", "Top query", "Action"]}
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
			</Card>
			{selected && (
				<Card title={`Queries for ${selected.path}`}>
					<DataTable
						empty="Google reports no queries for this page."
						columns={["Query", "Clicks", "Impressions", "Position"]}
						rows={selected.queries.map((q) => ({ key: q.query, cells: [q.query, number(q.clicks), number(q.impressions), position(q.position)] }))}
					/>
				</Card>
			)}
		</>
	);
}

function Queries({ data: { queries, gsc } }: Props) {
	return (
		<Card>
			<DataTable
				empty={noData(gsc)}
				columns={["Query", "Best page", "Position", "Clicks", "CTR", "Cannibalization"]}
				rows={queries.map((q) => ({
					key: q.query,
					cells: [
						q.query,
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
		</Card>
	);
}

function Conversions({ data: { pages, ga4 } }: Props) {
	const rows = pages.filter((p) => p.ga4).sort((a, b) => b.ga4!.keyEvents - a.ga4!.keyEvents || b.ga4!.sessions - a.ga4!.sessions);
	return (
		<Card>
			<DataTable
				empty={ga4 ? "No GA4 data yet. Click Sync." : "Optional: add a GA4 property ID in Settings."}
				columns={["Landing page", "Organic sessions", "Engagement rate", "Key events", "Click change"]}
				rows={rows.map((p) => ({
					key: p.path,
					cells: [p.path, number(p.ga4!.sessions), percent(p.ga4!.engagementRate), number(p.ga4!.keyEvents), p.change === null ? "—" : `${signed(p.change)}%`],
				}))}
			/>
			<Note>Sorted by key events: refresh work on the pages at the top is worth the most.</Note>
		</Card>
	);
}

function IndexStatus({ data: { posts, gsc }, busy, run }: Props) {
	// Problems first, then not yet inspected.
	const order = (post: TrackedPost) => (post.index ? (post.index.indexed ? 2 : 0) : 1);
	const sorted = [...posts].sort((a, b) => order(a.data) - order(b.data));
	if (!gsc) return <Empty>Connect Search Console in Settings to inspect URLs.</Empty>;
	return (
		<Card>
			<DataTable
				empty="No published posts yet."
				columns={["Post", "Status", "Google canonical", "Last crawl", "Action"]}
				rows={sorted.map(({ id, data }) => ({
					key: id,
					cells: [
						<Fragment>
							<TextLink href={contentHref(data.collection, data.entryId)}>{data.title}</TextLink>
							{data.lastError && !data.index && <Note>{data.lastError}</Note>}
						</Fragment>,
						data.index ? <Badge variant={data.index.indexed ? "success" : "error"}>{data.index.coverage}</Badge> : "Not checked",
						!data.index?.googleCanonical ? "—" : pagePath(data.index.googleCanonical) === pagePath(data.url) ? "This page" : data.index.googleCanonical,
						data.index?.lastCrawl ? day(data.index.lastCrawl) : "—",
						<ActionButton id="inspect" value={id} busy={busy} run={run}>Inspect</ActionButton>,
					],
				}))}
			/>
			<Note>Runs on publish and weekly, up to 50 URLs a day.</Note>
		</Card>
	);
}

function Guidelines({ data: { guidelines }, busy, run }: Props) {
	return (
		<Card title={`Learned content guidelines (${guidelines.length})`}>
			<DataTable
				empty="None yet."
				columns={["Guideline", "Action"]}
				rows={guidelines.map(({ id, data }) => ({
					key: id,
					cells: [data.text, <ActionButton id="delete_guideline" value={id} busy={busy} run={run}>Remove</ActionButton>],
				}))}
			/>
			<Note>Added by refresh audits and used in later drafts. Remove any that look wrong.</Note>
		</Card>
	);
}
