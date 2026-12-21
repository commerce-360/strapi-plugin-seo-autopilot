import { RULES, type Rule } from "../../lib/rules";

const KEY = "seo-autopilot:overview-opportunity-tabs" + ":" + (new URLSearchParams(globalThis.location?.search).get("site")??"all");
const DEFAULT_RULES: Rule[] = ["easy_win", "low_hanging", "gap"];

export function readOverviewTabs(): Rule[] {
	try {
		const saved = window.localStorage.getItem(KEY);
		if (saved === null) return DEFAULT_RULES;
		const values: unknown = JSON.parse(saved);
		if (Array.isArray(values)) {
			const valid = values.filter((value): value is Rule => typeof value === "string" && Object.hasOwn(RULES, value));
			return [...new Set(valid)];
		}
	} catch {
		return DEFAULT_RULES;
	}
	return DEFAULT_RULES;
}

export function saveOverviewTabs(rules: Rule[]): void {
	try {
		window.localStorage.setItem(KEY, JSON.stringify(rules));
	} catch {
		// The selection still works in this session when browser storage is unavailable.
	}
}
