/** Date-range math over the daily Search Console series. Pure. */
import type { DailyTotal } from "../types";

const DAY = 86_400_000;

export interface Totals {
	clicks: number;
	impressions: number;
	ctr: number;
	/** Impression-weighted average position, 0 without impressions. */
	position: number;
}

const blank = (date: string): DailyTotal => ({ date, clicks: 0, impressions: 0, ctr: 0, position: 0 });

/**
 * The last `days` days of data and the `days` before them, one row per day (a day Google leaves
 * out had no traffic). `complete` is false when the earlier window starts before the first day we
 * hold, so a change against it would be invented.
 */
export function windows(daily: DailyTotal[], days: number) {
	const first = daily[0]?.date;
	const last = daily.at(-1)?.date;
	if (!first || !last) return { current: [] as DailyTotal[], previous: [] as DailyTotal[], complete: false };
	const end = Date.parse(`${last}T00:00:00Z`);
	const rows = new Map(daily.map((row) => [row.date, row]));
	const iso = (ago: number) => new Date(end - ago * DAY).toISOString().slice(0, 10);
	const fill = (ago: number) => Array.from({ length: days }, (_, i) => rows.get(iso(ago + days - 1 - i)) ?? blank(iso(ago + days - 1 - i)));
	const previous = fill(days);
	return { current: fill(0), previous, complete: previous[0]!.date >= first };
}

/** Whether the source has enough history to show the earlier reporting window. */
export function hasPreviousPeriod(rows: readonly { date: string }[], days: number) {
	const start = rows[0]?.date;
	const end = rows.at(-1)?.date;
	return Boolean(start && end && Date.parse(end) - Date.parse(start) >= (2 * days - 1) * DAY);
}

export function totals(rows: DailyTotal[]): Totals {
	const clicks = rows.reduce((sum, r) => sum + r.clicks, 0);
	const impressions = rows.reduce((sum, r) => sum + r.impressions, 0);
	const weighted = rows.reduce((sum, r) => sum + r.position * r.impressions, 0);
	return { clicks, impressions, ctr: impressions ? clicks / impressions : 0, position: impressions ? weighted / impressions : 0 };
}

/** Change in percent, null without a base to compare with. */
export const change = (current: number, previous: number): number | null => (previous ? ((current - previous) / previous) * 100 : null);

/** Sums neighbouring values so a long range still draws as one short line. */
export function bucket(values: number[], points = 40): number[] {
	if (values.length <= points) return values;
	const size = Math.ceil(values.length / points);
	return Array.from({ length: Math.ceil(values.length / size) }, (_, i) => values.slice(i * size, (i + 1) * size).reduce((a, b) => a + b, 0));
}

/** The same, averaging, for positions; days without a position are skipped. */
export function bucketAverage(values: number[], points = 40): (number | null)[] {
	const size = Math.max(1, Math.ceil(values.length / points));
	return Array.from({ length: Math.ceil(values.length / size) }, (_, i) => {
		const part = values.slice(i * size, (i + 1) * size).filter((v) => v > 0);
		return part.length ? part.reduce((a, b) => a + b, 0) / part.length : null;
	});
}

/** Share of `part` in `whole` as a ratio, null without a whole. */
export const share = (part: number, whole: number): number | null => (whole ? part / whole : null);

/** The first UTC calendar day of the selected window, including today. */
export const periodStart = (days: number) => new Date(Date.now() - (days - 1) * DAY).toISOString().slice(0, 10);
