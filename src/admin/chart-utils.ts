const chartDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "2-digit", timeZone: "UTC" });

function chartDateLabel(value: string | number) {
	const normalized = typeof value === "string" && /^\d{4}-\d{2}$/.test(value) ? `${value}-01` : value;
	const date = new Date(normalized);
	if (!Number.isFinite(date.getTime())) return String(value);
	return date.getUTCFullYear() === new Date().getUTCFullYear() ? chartDay.format(date) : date.toISOString().slice(0, 10);
}

/** Spread up to six labels across the date axis, including both ends. */
export function chartDateAxis(values: readonly (string | number)[], style?: { color?: string; fontSize?: number }) {
	const dates = [...new Set(values)];
	const customValues = dates.length <= 6
		? dates
		: Array.from({ length: 6 }, (_, index) => dates[Math.round(index * (dates.length - 1) / 5)]!);
	return {
		axisLabel: { ...style, formatter: chartDateLabel, customValues, hideOverlap: true },
		splitLine: { show: false },
	};
}

export function chartNumberLabel(format: (value: number) => string) {
	return (value: number, index: number) => index < 4 ? format(value) : "";
}

export const chartGridLines = { lineStyle: { type: "solid" as const, opacity: 0.3 } };
