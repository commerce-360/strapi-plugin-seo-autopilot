/** Monthly keyword counts per position band, from Treg's past months and our own snapshots. */
import type { PluginContext } from "emdash";
import { updateKv } from "../lib/store";
import type { HistoryRow, MonthMetrics } from "../types";

const HISTORY_KEY = "history";
/** Three years per source. */
const KEEP = 72;

interface Stored {
	/** Domain or Search Console property the rows of each source belong to. */
	owner: Partial<Record<HistoryRow["source"], string>>;
	rows: HistoryRow[];
}

/** Add or replace months for one source. Rows kept for another domain or property are dropped. */
export async function saveHistory(ctx: PluginContext, source: HistoryRow["source"], owner: string, rows: HistoryRow[]): Promise<void> {
	if (!rows.length) return;
	const months = new Set(rows.map((r) => r.month));
	await updateKv<Stored>(ctx, HISTORY_KEY, { owner: {}, rows: [] }, (stored) => {
		const same = stored.owner[source] === owner;
		const kept = stored.rows.filter((r) => r.source !== source || (same && !months.has(r.month)));
		return {
			owner: { ...stored.owner, [source]: owner },
			rows: [...kept, ...rows].sort((a, b) => a.month.localeCompare(b.month)).slice(-KEEP),
		};
	});
}

export const tregHistoryRows = (history: MonthMetrics[]): HistoryRow[] =>
	history.map((m) => ({
		month: m.month,
		source: "dfs",
		bands: [m.positions.top3, m.positions.top10, m.positions.top20, m.positions.top50, m.positions.top100],
		keywords: m.keywords,
		traffic: m.traffic,
	}));

/** The months of one source for the current domain or property, oldest first. */
export async function readHistory(ctx: PluginContext, owners: Record<HistoryRow["source"], string>): Promise<HistoryRow[]> {
	const stored = await ctx.kv.get<Stored>(HISTORY_KEY);
	return (stored?.rows ?? []).filter((r) => stored!.owner[r.source] === owners[r.source]);
}
