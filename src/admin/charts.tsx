import { Chart } from "@cloudflare/kumo/components/chart";
import { BarChart, LineChart } from "echarts/charts";
import { GridComponent, LegendComponent, TooltipComponent } from "echarts/components";
import * as echarts from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import { useEffect, useState, type ComponentProps } from "react";
import { number, percent, position } from "../lib/format";
import { periodStart } from "../lib/dash";
import { BAND_LABELS } from "../lib/keywords";
import type { Backlinks, DailyTotal, HistoryRow, MonthMetrics } from "../types";
import { chartDateAxis, chartGridLines, chartNumberLabel } from "./chart-utils";
import { useDash } from "./range";
import { Empty } from "./ui";

echarts.use([BarChart, LineChart, GridComponent, LegendComponent, TooltipComponent, CanvasRenderer]);

export const PALETTE = ["#3b82f6", "#f97316", "#22c55e", "#a855f7", "#9ca3af"];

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

export type Options = ComponentProps<typeof Chart>["options"];

export function EChart({ options, height = 260 }: { options: Options; height?: number }) {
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
const grid = { left: 8, right: 12, top: 16, bottom: 36, containLabel: true };
const chartValueAxis = { type: "value" as const, splitNumber: 3, axisLabel: { formatter: chartNumberLabel(number) }, splitLine: chartGridLines };

export type Metric = "clicks" | "impressions" | "ctr" | "position" | "views";

const METRICS: Record<Metric, (value: number) => string> = { clicks: number, impressions: number, ctr: percent, position, views: number };

const DAY_MS = 86_400_000;

/**
 * One metric over the last `days` days of data, with the `days` before as a faded line. A day Google
 * leaves out had no traffic: its counts are zero, its CTR and position unknown.
 */
export function TrendChart({ daily, metric, days, compare = true }: {
	daily: ({ date: string } & Partial<Record<Metric, number>>)[];
	metric: Metric;
	days: number;
	compare?: boolean;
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
	const previous = compare ? window(days) : null;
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
						const currentLabel = `${date(days - 1 - i)}: ${format(current[i]!)}`;
						return previous ? `${currentLabel}<br/>${date(2 * days - 1 - i)}: ${format(previous[i]!)}` : currentLabel;
					},
				},
				grid: { left: 0, right: 0, top: 4, bottom: 2 },
				xAxis: { type: "category", show: false, boundaryGap: false, data: current.map((_, i) => i) },
				yAxis: { type: "value", show: false, scale: true, inverse },
				series: [
					...(previous ? [{ type: "line" as const, showSymbol: false, color: PALETTE[4], lineStyle: { width: 1.5, opacity: 0.6 }, data: previous }] : []),
					{ ...line, areaStyle: { ...line.areaStyle, origin: inverse ? "end" : "auto" }, data: current },
				],
			}}
		/>
	);
}

/** A small monthly line along the bottom of a number box. */
export function MonthTrend({ months, name }: { months: { month: string; value: number }[]; name: string }) {
	const { days } = useDash();
	const start = periodStart(days).slice(0, 7);
	const visible = months.filter((row) => row.month >= start);
	if (visible.length < 2) return null;
	return (
		<EChart
			height={64}
			options={{
				tooltip: { trigger: "axis", appendToBody: true },
				grid: { left: 0, right: 0, top: 4, bottom: 2 },
				xAxis: { type: "category", show: false, boundaryGap: false, data: visible.map((m) => m.month) },
				yAxis: { type: "value", show: false },
				series: [{ ...area(PALETTE[0]!), name, showSymbol: false, data: visible.map((m) => m.value) }],
			}}
		/>
	);
}

/** Estimated monthly organic traffic, one line per domain. */
export function TrafficChart({ domains }: { domains: { name: string; history: MonthMetrics[] }[] }) {
	const { days } = useDash();
	const start = periodStart(days).slice(0, 7);
	const usable = domains.map((domain) => ({ ...domain, history: domain.history.filter((point) => point.month >= start) }))
		.filter((domain) => domain.history.length > 0);
	if (!usable.length) return <Empty>No traffic history in this period</Empty>;
	const trafficSeries = usable.map((domain) => ({
		...domain,
		points: domain.history.map((m) => [Date.parse(`${m.month}-01T00:00:00Z`), m.traffic] as [number, number]),
	}));
	const dates = trafficSeries.flatMap((domain) => domain.points.map(([date]) => date)).sort((a, b) => a - b);
	return (
		<EChart
			options={{
				tooltip: { trigger: "axis" },
				legend,
				grid,
				xAxis: { type: "time", ...chartDateAxis(dates) },
				yAxis: chartValueAxis,
				series: trafficSeries.map((d, i) => ({
					...area(PALETTE[i % PALETTE.length]!),
					name: d.name,
					showSymbol: d.history.length === 1,
					data: d.points,
				})),
			}}
		/>
	);
}

/** Best positions darkest. */
const BAND_COLORS = ["#1d4ed8", "#3b82f6", "#93c5fd", "#f97316", "#9ca3af"];

/** Keywords per position band, one stacked bar per month. */
export function BandsChart({ history }: { history: HistoryRow[] }) {
	const { days } = useDash();
	const start = periodStart(days).slice(0, 7);
	const visible = history.filter((row) => row.month >= start);
	if (!visible.length) return <Empty>No position history in this period</Empty>;
	const dates = visible.map((row) => row.month);
	return (
		<EChart
			options={{
				tooltip: { trigger: "axis" },
				legend,
				grid,
				xAxis: { type: "category", data: dates, ...chartDateAxis(dates) },
				yAxis: chartValueAxis,
				series: BAND_LABELS.map((name, i) => ({
					type: "bar" as const,
					name,
					stack: "bands",
					color: BAND_COLORS[i]!,
					data: visible.map((row) => row.bands[i]!),
				})),
			}}
		/>
	);
}

/** Referring domains gained and lost per month. */
export function LinkChangeChart({ monthly }: { monthly: Backlinks["monthly"] }) {
	const { days } = useDash();
	const start = periodStart(days).slice(0, 7);
	const visible = monthly.filter((row) => row.month >= start);
	if (!visible.length) return <Empty>No monthly history in this period</Empty>;
	const dates = visible.map((row) => row.month);
	return (
		<EChart
			options={{
				tooltip: { trigger: "axis" },
				legend,
				grid,
				xAxis: { type: "category", data: dates, ...chartDateAxis(dates) },
				yAxis: chartValueAxis,
				series: [
					{ type: "bar", name: "New domains", color: PALETTE[2]!, data: visible.map((m) => m.newDomains) },
					{ type: "bar", name: "Lost domains", color: PALETTE[1]!, data: visible.map((m) => m.lostDomains) },
				],
			}}
		/>
	);
}

/** A tiny line with a soft fill, edge to edge, for the number boxes. */
export function Spark({ values, color, name = "", height = 56 }: { values: (number | null)[]; color: string; name?: string; height?: number }) {
	if (values.filter((v) => v !== null).length < 2) return <div style={{ height }} />;
	return (
		<EChart
			height={height}
			options={{
				tooltip: { trigger: "axis", appendToBody: true },
				grid: { left: 0, right: 0, top: 6, bottom: 0 },
				xAxis: { type: "category", show: false, boundaryGap: false, data: values.map((_, i) => i) },
				yAxis: { type: "value", show: false, scale: true },
				series: [{ ...area(color), name, lineStyle: { width: 2 }, data: values }],
			}}
		/>
	);
}

export interface Series {
	name: string;
	color: string;
	data: (number | null)[];
	dashed?: boolean;
	/** The right-hand axis, for a metric on another scale. */
	right?: boolean;
	fill?: boolean;
}

/** Lines over a shared category axis. Clicking a legend entry hides or shows its line. */
export function Lines({ x, series, inverse, height = 280, format = number, rightFormat = number, minY }: {
	x: string[];
	series: Series[];
	/** Best value at the top, as for positions. */
	inverse?: boolean;
	height?: number;
	format?: (value: number) => string;
	rightFormat?: (value: number) => string;
	minY?: number;
}) {
	const right = series.some((s) => s.right);
	const text = { color: "#6b7280" };
	return (
		<EChart
			height={height}
			options={{
				tooltip: { trigger: "axis", appendToBody: true, valueFormatter: (v: unknown) => (typeof v === "number" ? format(v) : "—") },
				legend: { ...legend, itemWidth: 8 },
				grid: { ...grid, right: right ? 8 : 12 },
				xAxis: {
					type: "category",
					boundaryGap: false,
					data: x,
					...chartDateAxis(x, text),
					axisTick: { show: false },
					...(inverse ? { axisLine: { show: false, onZero: false } } : {}),
				},
				yAxis: [
					{ ...chartValueAxis, inverse, min: minY, axisLabel: { ...text, formatter: chartNumberLabel(format) } },
					...(right ? [{ ...chartValueAxis, axisLabel: { ...text, formatter: chartNumberLabel(rightFormat) }, splitLine: { show: false } }] : []),
				],
				series: series.map((s) => ({
					type: "line" as const,
					name: s.name,
					color: s.color,
					showSymbol: s.data.filter((value) => value !== null).length === 1,
					connectNulls: true,
					smooth: 0.2,
					yAxisIndex: s.right ? 1 : 0,
					lineStyle: { width: s.dashed ? 1.5 : 2.5, type: s.dashed ? ("dashed" as const) : ("solid" as const), opacity: s.dashed ? 0.7 : 1 },
					...(s.fill && !s.dashed ? { areaStyle: { color: s.color, opacity: 0.08, origin: inverse ? ("end" as const) : ("auto" as const) } } : {}),
					data: s.data,
				})),
			}}
		/>
	);
}

/** A part-to-whole ring with a figure in the middle. */
export function Donut({ parts, center, sub, height = 180 }: {
	parts: { name: string; value: number; color: string }[];
	center: string;
	sub?: string;
	height?: number;
}) {
	return (
		<EChart
			height={height}
			options={{
				tooltip: { trigger: "item", appendToBody: true },
				title: { text: center, subtext: sub, left: "center", top: "center", itemGap: 2, textStyle: { fontSize: 22, fontWeight: 600 }, subtextStyle: { fontSize: 12 } },
				series: [
					{
						type: "pie",
						radius: ["62%", "88%"],
						avoidLabelOverlap: false,
						label: { show: false },
						itemStyle: { borderColor: "transparent", borderWidth: 2 },
						data: parts.map((p) => ({ name: p.name, value: p.value, itemStyle: { color: p.color } })),
					},
				],
			}}
		/>
	);
}

/** Stacked areas over a category axis, such as mentions per sentiment per day. */
export function Stacked({ x, series, height = 260 }: { x: string[]; series: { name: string; color: string; data: number[] }[]; height?: number }) {
	return (
		<EChart
			height={height}
			options={{
				tooltip: { trigger: "axis", appendToBody: true },
				legend: { ...legend, itemWidth: 8 },
				grid,
				xAxis: { type: "category", boundaryGap: false, data: x, ...chartDateAxis(x, { color: "#6b7280" }), axisTick: { show: false } },
				yAxis: { ...chartValueAxis, minInterval: 1, axisLabel: { ...chartValueAxis.axisLabel, color: "#6b7280" } },
				series: series.map((s) => ({
					type: "line" as const,
					name: s.name,
					stack: "total",
					color: s.color,
					showSymbol: false,
					lineStyle: { width: 1.5 },
					areaStyle: { color: s.color, opacity: 0.35 },
					data: s.data,
				})),
			}}
		/>
	);
}
