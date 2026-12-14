import type { PluginContext } from "emdash";
import { errorMessage } from "../lib/http";
import { hashId, now, updateKv } from "../lib/store";
import type { Settings } from "../types";
import type { SetupKeywordMetrics } from "./setup-keyword-types";
import { hasTregToken, keywordOverview, rankedKeywords } from "./treg";

const metricsKey = (settings: Settings) =>
	`setup:keyword-metrics:${hashId(JSON.stringify([settings.targetDomain, settings.locationCode, settings.languageCode]))}`;

export async function readSetupKeywordMetrics(ctx: PluginContext, settings: Settings) {
	const rows = await ctx.kv.get<SetupKeywordMetrics[]>(metricsKey(settings));
	return new Map((rows ?? []).map((row) => [row.keyword, row]));
}

export async function fetchSetupKeywordMetrics(ctx: PluginContext, settings: Settings, suggestions: SetupKeywordMetrics[]): Promise<string> {
	if (!hasTregToken(settings)) throw new Error("Add a Treg token in Settings");
	const batch = suggestions.filter(({ keyword }) => keyword.length <= 80 && keyword.split(/\s+/).length <= 10).slice(0, 40);
	if (!batch.length) return "No suggested keywords available for lookup";

	const at = now();
	const errors: string[] = [];
	const ranked = settings.targetDomain
		? await rankedKeywords(ctx, settings, batch.length * 3, at, batch.map(({ keyword }) => keyword)).catch((error: unknown) => {
			errors.push(errorMessage(error));
			return null;
		})
		: null;
	const rankings = new Map((ranked ?? []).map((row) => [row.keyword.toLowerCase(), row]));
	const missing = batch.filter(({ keyword }) => {
		const row = rankings.get(keyword);
		return row?.intent == null || row.volume == null || row.difficulty == null;
	});
	const overview = missing.length
		? await keywordOverview(ctx, settings, missing.map(({ keyword }) => keyword), at).catch((error: unknown) => {
			errors.push(errorMessage(error));
			return null;
		})
		: [];
	if (!ranked && !overview) throw new Error(errors[0] ?? "Treg keyword metrics are unavailable");

	const metrics = new Map((overview ?? []).map((row) => [row.keyword.toLowerCase(), row]));
	const rows = batch.map((suggestion) => {
		const { keyword } = suggestion;
		const ranking = rankings.get(keyword);
		const lookup = metrics.get(keyword);
		return {
			keyword,
			intent: lookup?.intent ?? ranking?.intent ?? suggestion.intent,
			volume: lookup?.volume ?? ranking?.volume ?? suggestion.volume,
			difficulty: lookup?.difficulty ?? ranking?.difficulty ?? suggestion.difficulty,
			traffic: ranked ? (ranking?.traffic ?? null) : suggestion.traffic,
		};
	});
	await updateKv<SetupKeywordMetrics[]>(ctx, metricsKey(settings), [], (previous) => {
		const refreshed = new Set(rows.map(({ keyword }) => keyword));
		return [...rows, ...previous.filter(({ keyword }) => !refreshed.has(keyword))].slice(0, 120);
	});
	const count = rows.filter(({ intent, volume, difficulty, traffic }) => intent !== null || volume !== null || difficulty !== null || traffic !== null).length;
	const message = count ? `Metrics available for ${count} of ${batch.length} keywords` : "Treg returned no metrics for these suggestions";
	return errors.length ? `${message}. Some metrics could not be fetched: ${errors[0]}` : message;
}
