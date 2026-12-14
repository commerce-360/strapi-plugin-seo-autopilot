import type { PluginContext } from "emdash";
import { loadSettings } from "../lib/settings";
import { store } from "../lib/store";
import type { Ideas, QueueItem } from "../types";
import { listCompetitors } from "./insights";
import { IDEAS_KEY, keywordId, lastRefresh } from "./keywords";
import type { QueueKeywordMetrics } from "./queue-types";
import { readSetupKeywordMetrics } from "./setup-keywords";

export async function readQueueKeywordMetrics(ctx: PluginContext, items: readonly QueueItem[]): Promise<Record<string, QueueKeywordMetrics>> {
	if (!items.length) return {};
	const keywords = new Set(items.map(({ keyword }) => keyword.toLowerCase()));
	const db = store(ctx);
	const [settings, refresh, research, ideas, competitors] = await Promise.all([
		loadSettings(ctx),
		lastRefresh(ctx),
		db.research.query({ orderBy: { createdAt: "desc" }, limit: 10 }),
		ctx.kv.get<Ideas>(IDEAS_KEY),
		listCompetitors(ctx),
	]);
	const [ranked, setup] = await Promise.all([
		refresh?.domain === settings.targetDomain ? db.keywords.getMany([...keywords].map(keywordId)) : undefined,
		readSetupKeywordMetrics(ctx, settings),
	]);

	const sources = [
		...(ranked?.values() ?? []),
		...research.items.flatMap(({ data }) => data.keywords),
		...setup.values(),
		...(ideas?.items ?? []),
		...competitors.flatMap(({ gap }) => gap),
	];
	const metrics = new Map<string, QueueKeywordMetrics>();
	for (const { keyword, difficulty, volume } of sources) {
		const term = keyword.toLowerCase();
		if (!keywords.has(term)) continue;
		const previous = metrics.get(term);
		metrics.set(term, {
			difficulty: previous?.difficulty ?? difficulty ?? null,
			volume: previous?.volume ?? volume ?? null,
		});
	}
	return Object.fromEntries(items.flatMap(({ id, keyword }) => {
		const value = metrics.get(keyword.toLowerCase());
		return value ? [[id, value] as const] : [];
	}));
}
