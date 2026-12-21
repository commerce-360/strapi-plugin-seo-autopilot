import { providerFeed } from "./worker";
import type { PluginContext } from "emdash";
import type { Settings } from "../types";
import { IMAGE_GENERATION_KEY, readImageSettings } from "./image-providers";
import { isProvider, JSON_MODES, PROVIDERS, type JsonMode } from "./providers";
import { readSettingsValues } from "./settings-values";
import { numbersFrequency, numbersHour, numbersWeekday } from "../services/numbers-schedule-utils";

export const SECRET_KEYS = [
	"tregToken",
	"llmApiKey",
	"gscServiceAccount",
	"pagespeedKey",
	"mailflareKey",
] as const;

export const TEXT_KEYS = [
	"llmProvider",
	"llmBaseUrl",
	"llmJsonMode",
	"llmModel",
	"writerModel",
	"languageCode",
	"draftCollection",
	"trackedCollections",
	"gscSiteUrl",
	"ga4PropertyId",
	"digestTo",
	"mailflareUrl",
	"mailflareFrom",
	"mailflareMailboxId",
	"brandTerms",
	"backlinks",
	"numbersFrequency",
] as const;

const SETTINGS_KEYS = [
	...SECRET_KEYS,
	...TEXT_KEYS,
	IMAGE_GENERATION_KEY,
	"locationCode",
	"budgetUsd",
	"budgetTokens",
	"digestDay",
	"keywordLimit",
	"numbersHour",
	"numbersWeekday",
] as const;

/** Read current settings, including on installations with retired credentials. */
export async function loadSettings(ctx: PluginContext): Promise<Settings> {
	const stored = await readSettingsValues(ctx, SETTINGS_KEYS);
	const remote = await providerFeed(ctx).loadProviders?.();
	const report = (ctx as PluginContext & { searchFeed?: unknown }).searchFeed
		? await ctx.kv.get<{source?: string; at: string}>("gsc:synced") : null;
	const text = (key: string, fallback = "") => {
		const value = stored.get(key);
		return typeof value === "string" && value.trim() ? value.trim() : fallback;
	};
	const chosen = text("llmProvider");
	const provider = isProvider(chosen) ? chosen : "anthropic";
	const preset = PROVIDERS[provider];
	const jsonMode = text("llmJsonMode");
	const model = text("llmModel", preset.model);
	const llmBaseUrl = preset.baseUrl || text("llmBaseUrl").replace(/\/+$/, "").replace(/\/chat\/completions$/, "");
	const list = (value: string) => value.split(",").map((item) => item.trim()).filter(Boolean);
	const amount = (key: string) => Math.max(0, Number(stored.get(key)) || 0);
	const day = stored.get("digestDay");
	return {
		analyticsDate: remote?.analytics ? remote.analyticsAt : undefined,
		analyticsStatus:remote?.analyticsStatus,
		speedWorkerDate:remote?.speedConnected ? remote.observedAt : undefined,
		digestTransport:Boolean(ctx.email),
		...(report?.source === "worker" ? {reportDate: report.at} : {}),
		...readImageSettings(stored.get(IMAGE_GENERATION_KEY), { llmProvider: provider, llmBaseUrl }),
		tregToken: text("tregToken"),
		llmProvider: provider,
		llmBaseUrl,
		llmJsonMode: Object.hasOwn(JSON_MODES, jsonMode) ? (jsonMode as JsonMode) : "schema",
		llmModel: model,
		llmApiKey: text("llmApiKey"),
		targetDomain: siteDomain(ctx.site?.url, text("gscSiteUrl")),
		locationCode: Number(stored.get("locationCode")) || 2840,
		languageCode: text("languageCode", "en"),
		draftCollection: text("draftCollection", "blog"),
		trackedCollections: list(text("trackedCollections", "blog")),
		gscServiceAccount: text("gscServiceAccount"),
		gscSiteUrl: text("gscSiteUrl"),
		// A preset without a separate writing model follows the chosen main model.
		writerModel: text("writerModel", preset.writerModel === preset.model ? model : preset.writerModel),
		ga4PropertyId: text("ga4PropertyId").replace(/^properties\//, ""),
		pagespeedKey: text("pagespeedKey"),
		budgetUsd: amount("budgetUsd"),
		budgetTokens: amount("budgetTokens"),
		digestTo: text("digestTo"),
		digestDay: typeof day === "number" ? day : -1,
		mailflareUrl: text("mailflareUrl").replace(/\/+$/, ""),
		mailflareKey: text("mailflareKey"),
		mailflareFrom: text("mailflareFrom"),
		mailflareMailboxId: text("mailflareMailboxId"),
		brandTerms: list(text("brandTerms")),
		backlinks: text("backlinks") === "on",
		keywordLimit: Math.min(1000, amount("keywordLimit") || 1000),
		numbersHour: numbersHour(stored.get("numbersHour")),
		numbersFrequency: numbersFrequency(stored.get("numbersFrequency")),
		numbersWeekday: numbersWeekday(stored.get("numbersWeekday")),
	};
}

/** Hosts that only exist on the machine or network the site runs on. */
const LOCAL = /^(localhost|[^:/]+\.(localhost|local|test)|\d+\.\d+\.\d+\.\d+|\[)(:|$)|^[^.]*$/;

/**
 * Our public domain: the site URL set in the CMS, else the Search Console property
 * (a local site has no public URL). Empty when neither gives one.
 */
export function siteDomain(siteUrl = "", gscProperty = ""): string {
	for (const candidate of [siteUrl, gscProperty.replace(/^sc-domain:/, "")]) {
		const domain = normalizeDomain(candidate).replace(/:\d+$/, "");
		if (domain && !LOCAL.test(domain)) return domain;
	}
	return "";
}

export function normalizeDomain(input: string): string {
	return input
		.trim()
		.toLowerCase()
		.replace(/^[a-z]+:\/\//, "")
		.replace(/^www\./, "")
		.replace(/[/?#].*$/, "");
}
