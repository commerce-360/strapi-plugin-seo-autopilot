import { Badge, Select } from "@cloudflare/kumo";
import { useState } from "react";
import { compact, number, percent, position } from "../../lib/format";
import type { ActionKind, NextAction } from "../../services/actions";
import { kpis as totals } from "../../services/kpis";
import type { Views } from "../../views";
import { contentHref, pageHref, useLiveUsers, useView, type Run } from "../api";
import { Boxes, type Box } from "../boxes";
import { TrafficChart, TrendChart, type Metric } from "../charts";
import { ActionButton, BarButton, Card, Count, DataTable, Hint, Note, Page, Stat, TextLink } from "../ui";

const KINDS: Record<ActionKind, string> = {
	error: "Site error",
	not_indexed: "Not indexed",
	decay: "Decay",
	low_ctr: "Low CTR",
	striking: "Striking distance",
	cannibalization: "Cannibalization",
	gap: "Competitor gap",
};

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

export function Overview() {
	const { data, error, busy, run } = useView("overview");
	const [days, setDays] = useRange();
	// Without Search Console the button refreshes the billed estimate instead.
	const source = data?.gsc ? "sync_now" : "overview_refresh";
	const sync = async () => {
		await run(source);
		if (data?.ga4) await run("ga4_now");
	};
	return (
		<Page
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
			{(data) => <Content data={data} days={days} busy={busy} run={run} />}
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
function numberBoxes(data: Views["overview"], days: number, live: ReturnType<typeof useLiveUsers>): Box[] {
	const { views, health, ai, domain } = data;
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
	if (data.distribution.some(([, count]) => count > 0)) {
		add(
			"queries",
			<Stat
				label="Queries by position"
				value={
					<span className="flex flex-col gap-1 text-sm font-normal">
						{data.distribution.map(([band, count]) => (
							<span key={band} className="flex justify-between gap-4">
								<span className="text-kumo-subtle">{band}</span>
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
	for (const [level, label] of [["onpage", "On-page score"], ["crawl", "Crawl score"], ["speed", "Speed score"]] as const) {
		const summary = health[level];
		if (summary) add(level, <Stat label={label} value={summary.score} />);
	}
	if (ai.checked) {
		add(
			"ai",
			<Stat
				label="Cited in AI Overviews"
				value={`${Math.round((ai.cited / ai.checked) * 100)}%`}
				note={
					<>
						<Count value={ai.cited} /> of <Count value={ai.checked} /> tracked keywords, <Count value={ai.shown} /> show an overview
					</>
				}
			/>,
		);
	}
	return boxes;
}

function Content({ data, days, busy, run }: { data: Views["overview"]; days: number; busy: string; run: Run }) {
	const { domain, competitors } = data;
	const boxes = numberBoxes(data, days, useLiveUsers(data.ga4));
	return (
		<>
			{boxes.length ? <Boxes boxes={boxes} /> : <Note>No numbers yet. Connect your data in Settings, then sync.</Note>}

			<NextActions actions={data.actions} busy={busy} run={run} />

			{(!data.daily.length || competitors.length > 0) && (
				<Card title="Estimated traffic">
					<TrafficChart
						domains={[
							...(domain ? [{ name: "You", history: domain.history }] : []),
							...competitors.map((c) => ({ name: c.domain, history: c.history })),
						]}
					/>
				</Card>
			)}
		</>
	);
}

function NextActions({ actions, busy, run }: { actions: NextAction[]; busy: string; run: Run }) {
	const control = (action: NextAction) => {
		if (action.run) {
			return (
				<ActionButton id={action.run.id} value={action.run.value} busy={busy} run={run}>
					{action.button}
				</ActionButton>
			);
		}
		const href = action.entry
			? contentHref(action.entry.collection, action.entry.id)
			: action.page
				? pageHref(action.page)
				: action.url;
		return href ? <TextLink href={href}>{action.button}</TextLink> : null;
	};
	return (
		<Card title="Next actions">
			<DataTable
				empty="Nothing to do yet. Connect Search Console, run the site checks, or add a competitor."
				columns={["Why", "What", "Details", "Action"]}
				rows={actions.map((action) => ({
					key: action.key,
					cells: [<Badge variant={action.kind === "error" || action.kind === "decay" ? "error" : "secondary"}>{KINDS[action.kind]}</Badge>, action.subject, action.detail, control(action)],
				}))}
			/>
			{actions.some((a) => a.button === "Rewrite title") && <Note>Rewrite title opens the post; use the SEO Autopilot panel there.</Note>}
		</Card>
	);
}
