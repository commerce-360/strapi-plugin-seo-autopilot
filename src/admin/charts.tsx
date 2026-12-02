import { Chart } from "@cloudflare/kumo/components/chart";
import { BarChart, LineChart } from "echarts/charts";
import { GridComponent, LegendComponent, TooltipComponent } from "echarts/components";
import * as echarts from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import { useEffect, useState, type ComponentProps } from "react";
import { number, percent, position } from "../lib/format";
import { BAND_LABELS } from "../lib/keywords";
import type { Backlinks, DailyTotal, HistoryRow, MonthMetrics } from "../types";
import { Empty } from "./ui";

echarts.use([BarChart, LineChart, GridComponent, LegendComponent, TooltipComponent, CanvasRenderer]);

const PALETTE = ["#3b82f6", "#f97316", "#22c55e", "#a855f7", "#9ca3af"];

/** The admin marks its theme on the root element. */
function useDarkMode() {
	const read = () => {
		const root = document.documentElement;
		const theme = root.getAttribute("data-mode") ?? root.getAttribute("data-theme");
		if (theme === "dark" || theme === "light") return theme === "dark";
		return window.matchMedia("(prefers-color-scheme: dark)").matches;
	};
	const [dark, setDark] = useState(read);
	useEffect(() => {
		const observer = new MutationObserver(() => setDark(read()));
		observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-mode", "data-theme"] });
		return () => observer.disconnect();
	}, []);
	return dark;
}

type Options = ComponentProps<typeof Chart>["options"];

function EChart({ options, height = 260 }: { options: Options; height?: number }) {
	const dark = useDarkMode();
	return <Chart echarts={echarts} isDarkMode={dark} height={height} options={{ color: PALETTE, ...options }} />;
}

/** A thick line over a fill that fades from the line's color down to nothing. */
const area = (color: string) => ({
	type: "line" as const,
	showSymbol: false,
	color,
	lineStyle: { width: 3 },
	areaStyle: {
		color: {
			type: "linear" as const,
			x: 0,
			y: 0,
			x2: 0,
			y2: 1,
			colorStops: [
				{ offset: 0, color: `${color}66` },
				{ offset: 1, color: `${color}00` },
			],
		},
	},
});

const legend = { bottom: 0, icon: "circle" };
const grid = { left: 48, right: 12, top: 16, bottom: 56 };

export type Metric = "clicks" | "impressions" | "ctr" | "position" | "views";

const METRICS: Record<Metric, (value: number) => string> = { clicks: number, impressions: number, ctr: percent, position, views: number };

const DAY_MS = 86_400_000;

/**
 * One metric over the last `days` days of data, with the `days` before as a faded line. A day Google
 * leaves out had no traffic: its counts are zero, its CTR and position unknown.
 */
export function TrendChart({ daily, metric, days }: {
	daily: ({ date: string } & Partial<Record<Metric, number>>)[];
	metric: Metric;
	days: number;
}) {
	if (daily.length < 2) return null;
	const end = Date.parse(`${daily.at(-1)!.date}T00:00:00Z`);
	const rows = new Map(daily.map((row) => [row.date, row]));
	const date = (ago: number) => new Date(end - ago * DAY_MS).toISOString().slice(0, 10);
	const missing = metric === "ctr" || metric === "position" ? null : 0;
	/** `days` values, oldest first, ending `ago` days before the newest day. */
	const window = (ago: number) => Array.from({ length: days }, (_, i) => rows.get(date(ago + days - 1 - i))?.[metric] ?? missing);
	const format = (value: number | null) => (value === null ? "—" : METRICS[metric](value));
	const current = window(0);
	const previous = window(days);
	// Position 1 is best, so that axis runs downwards and the fill still reaches the bottom edge.
	const inverse = metric === "position";
	const line = area(PALETTE[0]!);
	return (
		<EChart
			height={64}
			options={{
				tooltip: {
					trigger: "axis",
					appendToBody: true,
					// Only dates and numbers formatted here reach this HTML.
					dangerousHtmlFormatter: (params: unknown) => {
						const i = (params as { dataIndex: number }[])[0]!.dataIndex;
						return `${date(days - 1 - i)}: ${format(current[i]!)}<br/>${date(2 * days - 1 - i)}: ${format(previous[i]!)}`;
					},
				},
				grid: { left: 0, right: 0, top: 4, bottom: 2 },
				xAxis: { type: "category", show: false, boundaryGap: false, data: current.map((_, i) => i) },
				yAxis: { type: "value", show: false, scale: true, inverse },
				series: [
					{ type: "line", showSymbol: false, color: PALETTE[4], lineStyle: { width: 1.5, opacity: 0.6 }, data: previous },
					{ ...line, areaStyle: { ...line.areaStyle, origin: inverse ? "end" : "auto" }, data: current },
				],
			}}
		/>
	);
}

/** A small monthly line along the bottom of a number box. */
export function MonthTrend({ months, name }: { months: { month: string; value: number }[]; name: string }) {
	if (months.length < 2) return null;
	return (
		<EChart
			height={64}
			options={{
				tooltip: { trigger: "axis", appendToBody: true },
				grid: { left: 0, right: 0, top: 4, bottom: 2 },
				xAxis: { type: "category", show: false, boundaryGap: false, data: months.map((m) => m.month) },
				yAxis: { type: "value", show: false },
				series: [{ ...area(PALETTE[0]!), name, showSymbol: false, data: months.map((m) => m.value) }],
			}}
		/>
	);
}

/** Estimated monthly organic traffic, one line per domain. */
export function TrafficChart({ domains }: { domains: { name: string; history: MonthMetrics[] }[] }) {
	const usable = domains.filter((d) => d.history.length > 1);
	if (!usable.length) return <Empty>No traffic history yet</Empty>;
	return (
		<EChart
			options={{
				tooltip: { trigger: "axis" },
				legend,
				grid,
				xAxis: { type: "time" },
				yAxis: { type: "value" },
				series: usable.map((d, i) => ({
					...area(PALETTE[i % PALETTE.length]!),
					name: d.name,
					data: d.history.map((m) => [Date.parse(`${m.month}-01T00:00:00Z`), m.traffic]),
				})),
			}}
		/>
	);
}

/** Best positions darkest. */
const BAND_COLORS = ["#1d4ed8", "#3b82f6", "#93c5fd", "#f97316", "#9ca3af"];

/** Keywords per position band, one stacked bar per month. */
export function BandsChart({ history }: { history: HistoryRow[] }) {
	if (!history.length) return <Empty>No position history yet</Empty>;
	return (
		<EChart
			options={{
				tooltip: { trigger: "axis" },
				legend,
				grid,
				xAxis: { type: "category", data: history.map((row) => row.month) },
				yAxis: { type: "value" },
				series: BAND_LABELS.map((name, i) => ({
					type: "bar" as const,
					name,
					stack: "bands",
					color: BAND_COLORS[i]!,
					data: history.map((row) => row.bands[i]!),
				})),
			}}
		/>
	);
}

/** Referring domains gained and lost per month. */
export function LinkChangeChart({ monthly }: { monthly: Backlinks["monthly"] }) {
	if (!monthly.length) return <Empty>No monthly history yet</Empty>;
	return (
		<EChart
			options={{
				tooltip: { trigger: "axis" },
				legend,
				grid,
				xAxis: { type: "category", data: monthly.map((m) => m.month) },
				yAxis: { type: "value" },
				series: [
					{ type: "bar", name: "New domains", color: PALETTE[2]!, data: monthly.map((m) => m.newDomains) },
					{ type: "bar", name: "Lost domains", color: PALETTE[1]!, data: monthly.map((m) => m.lostDomains) },
				],
			}}
		/>
	);
}
