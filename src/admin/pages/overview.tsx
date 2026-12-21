import {Reports} from "../../../strapi/admin/reports";
import {googleReport,ReportTrend} from "../../../strapi/admin/reports";
import { ChartLineUpIcon, ChatsIcon, LightbulbIcon, MagnifyingGlassIcon, SparkleIcon, TrendUpIcon, TrophyIcon, WarningIcon } from "@phosphor-icons/react";
import { compact, day, number, percent } from "../../lib/format";
import { bucket, change, periodStart, totals, windows } from "../../lib/dash";
import type { HistoryRow } from "../../types";
import type { MentionRow, Views } from "../../views";
import { goTo, useView, type Run } from "../api";
import { Donut, Lines, Spark } from "../charts";
import { Delta, Kpi, NoData, Pill, PlatformIcon, Section, TONES, type Tone } from "../kit";
import { useDash } from "../range";
import { Page, PageLink, Source } from "../ui";
import { TopQueries } from "./overview-queries";

type Data = Views["home"];

export function Overview() {
	const { data, error, busy, run } = useView("home");
	return (
		<Page range data={data} error={error}>
			{(data) => <Home data={data} busy={busy} run={run} />}
		</Page>
	);
}

/** Monthly rows of one source: Search Console once it has two months, else Treg. */
function monthly(history: HistoryRow[]): HistoryRow[] {
	const gsc = history.filter((r) => r.source === "gsc");
	return gsc.length >= 2 ? gsc : history.filter((r) => r.source === "dfs").length ? history.filter((r) => r.source === "dfs") : gsc;
}

function Home({ data, busy, run }: { data: Data; busy: string; run: Run }) {
	const { days, compare } = useDash();
	const win = windows(data.daily, days);
	const report = googleReport(data.reports);
	const now = totals(win.current);
	const before = totals(win.previous);
	const canCompare = compare && win.complete;
	const hasSearch = data.daily.length > 0;

	const months = monthly(data.history);
	const top3 = months.at(-1);
	const top3Before = months.at(-2);
	const visibleMonths = months.filter((m) => m.month >= periodStart(days).slice(0, 7));

	const start = periodStart(days);
	const previousStart = periodStart(2 * days);
	const mentionNow = data.mentions.dates.filter((date) => date >= start).length;
	const mentionBefore = data.mentions.dates.filter((date) => date >= previousStart && date < start).length;
	const aiShare = data.ai.shown ? data.ai.cited / data.ai.shown : null;

	const kpi = (tone: Tone) => ({ tone });
	return (
		<>
			<Reports reports={data.reports}/>
<div className="sa-grid4">
				<Kpi
					{...kpi("blue")}
					icon={MagnifyingGlassIcon}
					label="Organic traffic"
					value={hasSearch ? compact(now.clicks) : report?.clicks != null ? compact(report.clicks) : "—"}
					delta={hasSearch && canCompare ? <Delta value={change(now.clicks, before.clicks)} /> : undefined}
					note={hasSearch ? `Clicks, last ${days} days` : report ? report.start+" – "+report.end : "Waiting for Google reports"}
					chart={<Spark values={bucket(win.current.map((r) => r.clicks))} color={TONES.blue} name="Clicks" />}
					onClick={() => goTo("performance")}
				/>
				<Kpi
					{...kpi("green")}
					icon={SparkleIcon}
					label="AI Overview presence"
					value={aiShare === null ? "—" : percent(aiShare)}
					note={data.ai.shown ? `Cited in ${data.ai.cited} of ${data.ai.shown} AI Overviews` : "Needs Treg keyword data"}
					onClick={() => goTo("visibility")}
				/>
				<Kpi
					{...kpi("purple")}
					icon={TrophyIcon}
					label="Top 3 rankings"
					value={top3 ? compact(top3.bands[0]) : "—"}
					delta={top3 && top3Before && compare ? <Delta value={change(top3.bands[0], top3Before.bands[0])} /> : undefined}
					note={top3 ? `Keywords at position 1 to 3, ${top3.month}` : "Sync Search Console or refresh keywords"}
					chart={<Spark values={visibleMonths.map((m) => m.bands[0])} color={TONES.purple} name="Keywords" />}
					onClick={() => goTo("keywords")}
				/>
				<Kpi
					{...kpi("orange")}
					icon={ChatsIcon}
					label="Brand mentions"
					value={data.mentions.total ? compact(mentionNow) : "—"}
					delta={data.mentions.total && compare ? <Delta value={change(mentionNow, mentionBefore)} /> : undefined}
					note={data.mentions.total ? `Last ${days} days, ${number(data.mentions.total)} stored` : data.mentions.configured ? "Refresh mentions on Comments" : "Needs Treg"}
					onClick={() => goTo("comments")}
				/>
			</div>

			<div className="sa-split">
				<Trend data={data} />
				<Visibility data={data} share={aiShare} />
			</div>

			<TopQueries data={data} busy={busy} run={run} />
			<div className="sa-duo">
				<Insights data={data} />
				<Recent data={data} start={start} />
			</div>
		</>
	);
}

function Trend({ data }: { data: Data }) {
	const { days, compare } = useDash();
	const win = windows(data.daily, days);
	const dates = win.current.map((r) => r.date);
	return (
		<Section
			icon={ChartLineUpIcon}
			title="Performance trend"
			action={data.syncedAt ? <span className="sa-muted">Synced {day(data.syncedAt)}</span> : undefined}
		>
			{data.daily.length ? (
				<>
					<Lines
						x={dates}
						format={number}
						rightFormat={compact}
						series={[
							{ name: "Organic clicks", color: TONES.blue, data: win.current.map((r) => r.clicks), fill: true },
							{ name: "Impressions", color: TONES.gray, data: win.current.map((r) => r.impressions), right: true },
							...(compare && win.complete
								? [{ name: "Clicks, previous period", color: TONES.blue, data: win.previous.map((r) => r.clicks), dashed: true }]
								: []),
						]}
					/>
					<span className="sa-muted">
						<Source>GSC</Source> Measured clicks and impressions per day. Impressions use the right axis. AI Overview mentions have no daily history.
					</span>
				</>
			) : (
				googleReport(data.reports) ? <ReportTrend report={googleReport(data.reports)!} days={days} metric="clicks"/> : <NoData>
					No Search Console data yet. Connect it in <PageLink page="settings">Settings</PageLink>, then sync.
				</NoData>
			)}
		</Section>
	);
}

function Visibility({ data, share }: { data: Data; share: number | null }) {
	const { ai } = data;
	return (
		<Section icon={SparkleIcon} tone="purple" title="AEO visibility">
			{ai.shown ? (
				<>
					<Donut
						center={percent(share!)}
						sub="in AI Overviews"
						parts={[
							{ name: "Cites us", value: ai.cited, color: TONES.green },
							{ name: "Shown without us", value: ai.shown - ai.cited, color: "#d1d5db" },
						]}
					/>
					<div className="sa-stack" style={{ gap: 8 }}>
						<Row color={TONES.green} label="In AI Overview" value={percent(share!)} />
						<Row color="#d1d5db" label="Not in AI Overview" value={percent(1 - share!)} />
					</div>
					<div className="sa-banner" style={{ "--tone": TONES.green } as React.CSSProperties}>
						<TrendUpIcon size={18} />
						<span>
							Your site is cited in {ai.cited} of {ai.shown} AI Overviews among {ai.known} keywords checked. <Source>Treg</Source>
						</span>
					</div>
				</>
			) : (
				<NoData>
					No AI Overview data. Refresh keywords under <PageLink page="research">Keyword research</PageLink> (billed) to see where AI Overviews cite you.
				</NoData>
			)}
		</Section>
	);
}

const Row = ({ color, label, value }: { color: string; label: string; value: string }) => (
	<div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
		<i style={{ width: 8, height: 8, borderRadius: 99, background: color }} />
		<span style={{ flex: 1 }}>{label}</span>
		<strong>{value}</strong>
	</div>
);

function Insights({ data }: { data: Data }) {
	const icons = { success: [TrendUpIcon, "green"], info: [LightbulbIcon, "orange"], warning: [WarningIcon, "red"] } as const;
	return (
		<Section icon={SparkleIcon} tone="purple" title="AI Overview insights" action={<PageLink page="visibility">View details →</PageLink>}>
			{data.insights.length ? (
				<ul className="sa-list">
					{data.insights.map((item) => {
						const [Icon, tone] = icons[item.tone];
						return (
							<li key={item.title} style={{ "--tone": TONES[tone] } as React.CSSProperties}>
								<span className="sa-icon bg-transparent" style={{ backgroundColor: 'transparent', padding: 0 }}>
									<Icon size={16} weight="fill" />
								</span>
								<div className="sa-grow">
									<div className="sa-title">{item.title}</div>
									<div className="sa-muted">{item.text}</div>
									{item.page && <PageLink page={item.page}>{item.link ?? "Open"}</PageLink>}
								</div>
							</li>
						);
					})}
				</ul>
			) : (
				<NoData>Insights appear once there is Search Console, keyword or audit data.</NoData>
			)}
		</Section>
	);
}

export const SENTIMENT_TONE = { positive: "green", neutral: "gray", negative: "red" } as const;

export function MentionLine({ m }: { m: MentionRow }) {
	return (
		<li>
			<PlatformIcon platform={m.platform} />
			<div className="sa-grow">
				<div className="sa-clamp" style={{ WebkitLineClamp: 2 }}>“{m.snippet || m.title}”</div>
				<div className="sa-muted">
					{m.platform} · {day(m.publishedAt)}
				</div>
			</div>
			<Pill tone={SENTIMENT_TONE[m.sentiment]}>{m.sentiment[0]!.toUpperCase() + m.sentiment.slice(1)}</Pill>
		</li>
	);
}

function Recent({ data, start }: { data: Data; start: string }) {
	const recent = data.mentions.recent.filter((mention) => mention.publishedAt >= start);
	return (
		<Section icon={ChatsIcon} tone="orange" title="Recent brand mentions">
			{recent.length ? (
				<ul className="sa-list">
					{recent.map((m) => (
						<MentionLine key={m.id} m={m} />
					))}
				</ul>
			) : (
				<NoData>
					{data.mentions.configured ? (
						<>
							No mentions in this period. Open <PageLink page="comments">Brand mentions</PageLink> and refresh.
						</>
					) : (
						"Brand mentions need a Treg connection in Settings."
					)}
				</NoData>
			)}
		</Section>
	);
}

