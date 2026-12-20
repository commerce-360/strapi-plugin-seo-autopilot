import { Chart } from "@cloudflare/kumo/components/chart";
import { LineChart } from "echarts/charts";
import { GridComponent, LegendComponent, TooltipComponent } from "echarts/components";
import * as echarts from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import { useState } from "react";
import { AUDIT_SEVERITIES, issueTotals } from "../../../lib/audit";
import type { AuditRun } from "../../../lib/audit-types";
import { chartDateAxis, chartGridLines, chartNumberLabel } from "../../chart-utils";
import { number } from "../../../lib/format";
import { useDash } from "../../range";
import { NoData, Section, TONES } from "../../kit";
import { AuditSelect } from "./select";
import { formatAuditTime, localDate, SEVERITY_LABELS, SEVERITY_TONES } from "./utils";

echarts.use([LineChart, GridComponent, LegendComponent, TooltipComponent, CanvasRenderer]);

const updateChart = { notMerge: true };

export function IssuesTrend({ runs, open }: { runs: AuditRun[]; open: (audit: AuditRun) => void }) {
	const { days } = useDash();
	const [selected, setSelected] = useState<Record<string, boolean>>({});
	const first = Date.parse(`${localDate(days - 1)}T00:00:00`);
	const last = Date.parse(`${localDate()}T23:59:59.999`);
	const visible = runs.filter(({ date }) => Date.parse(date) >= first && Date.parse(date) <= last);
	const data = visible.map(({ date, categories }) => ({ time: Date.parse(date), totals: issueTotals(categories) }));

	return (
		<Section title="Issues Trend" action={
			<AuditSelect
				aria-label="Open historical audit details"
				placeholder="Audit details"
				value=""
				items={Object.fromEntries([...visible].reverse().map(({ id, date }) => [id, formatAuditTime(date)]))}
				onValueChange={(id) => {
					const audit = visible.find((item) => item.id === id);
					if (audit) open(audit);
				}}
			/>}>
			{visible.length > 0 ? (
				<>
					<Chart
						echarts={echarts}
						height={220}
						optionUpdateBehavior={updateChart}
						options={{
							animation: false,
							grid: { left: 4, right: 12, top: 12, bottom: 34, containLabel: true },
							legend: { bottom: 0, icon: "circle", selected, textStyle: { color: TONES.gray, fontSize: 13 } },
							tooltip: { trigger: "axis", appendToBody: true, textStyle: { fontSize: 13 } },
							xAxis: { type: "time", ...chartDateAxis(data.map(({ time }) => time), { fontSize: 13 }) },
							yAxis: { type: "value", minInterval: 1, splitNumber: 3, axisLabel: { fontSize: 13, formatter: chartNumberLabel(number) }, splitLine: chartGridLines },
							series: AUDIT_SEVERITIES.map((severity) => {
								const color = TONES[SEVERITY_TONES[severity]];
								return {
									type: "line" as const,
									name: `${SEVERITY_LABELS[severity]}s`,
									color,
									symbol: ["rect", "diamond", "circle"][AUDIT_SEVERITIES.indexOf(severity)],
									symbolSize: 7,
									showSymbol: true,
									lineStyle: { width: 2 },
									areaStyle: { color, opacity: 0.08 },
									data: data.map(({ time, totals }) => ({ name: formatAuditTime(new Date(time).toISOString()), value: [time, totals[severity]] })),
								};
							}),
						}}
						onEvents={{
							click: ({ dataIndex, componentType }) => {
								const audit = dataIndex === undefined ? undefined : visible[dataIndex];
								if (componentType === "series" && audit) open(audit);
							},
							legendselectchanged: ({ selected }) => setSelected(selected),
						}}
					/>
				</>
			) : <NoData>No completed crawls in this period.</NoData>}
		</Section>
	);
}
