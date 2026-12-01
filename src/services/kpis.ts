/** Totals for a window of the daily series and the window before it. */
import type { DailyTotal } from "../types";
import { daysAgo } from "./google";

export interface Totals {
	clicks: number;
	impressions: number;
	ctr: number;
	position: number;
}

export interface Kpis {
	current: Totals;
	previous: Totals;
}

function total(rows: DailyTotal[]): Totals {
	const clicks = rows.reduce((sum, r) => sum + r.clicks, 0);
	const impressions = rows.reduce((sum, r) => sum + r.impressions, 0);
	const weighted = rows.reduce((sum, r) => sum + r.position * r.impressions, 0);
	return { clicks, impressions, ctr: impressions ? clicks / impressions : 0, position: impressions ? weighted / impressions : 0 };
}

/** Totals for the last `days` days of data and the `days` before. */
export function kpis(daily: DailyTotal[], days = 28): Kpis | null {
	const last = daily.at(-1)?.date;
	if (!last) return null;
	// Windows end at the newest day Google has, not today.
	const end = Date.parse(`${last}T00:00:00Z`);
	const within = (from: number, to: number) => {
		const [start, stop] = [daysAgo(from, end), daysAgo(to, end)];
		return daily.filter((r) => r.date >= start && r.date <= stop);
	};
	return { current: total(within(days - 1, 0)), previous: total(within(2 * days - 1, days)) };
}
