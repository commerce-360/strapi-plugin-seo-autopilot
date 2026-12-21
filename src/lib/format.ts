/** Pure helpers shared by the server and the admin pages. */
import type { Keyword, PageSnapshot, TrafficStatus } from "../types";

export const show = (value: number | string | null | undefined) => (value === null || value === undefined ? "—" : String(value));

export const signed = (value: number | null) => (value === null ? "—" : value > 0 ? `+${value}` : String(value));

export const number = (value: number) => Math.round(value).toLocaleString("en-US");

/** 18,250 becomes "18.3k". Below 10,000 the full number is short enough. */
export const compact = (value: number, from = 10_000) =>
	Math.abs(value) < from
		? number(value)
		: Math.round(value).toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 }).replace("K", "k");

export const percent = (ratio: number) => `${(ratio * 100).toFixed(1)}%`;

export const position = (value: number) => (value ? value.toFixed(1) : "—");

export const day = (iso: string) => iso.slice(0, 10);

/** Ranking effort, from Treg keyword difficulty (0-100). */
export const effort = ({ difficulty }: Keyword) =>
	difficulty === null || difficulty === undefined ? "—" : difficulty < 30 ? "Low" : difficulty < 60 ? "Medium" : "High";

export const pagePath = (url: string) => {
	try {
		return new URL(url, "http://local").pathname.replace(/\/+$/, "") || "/";
	} catch {
		return "";
	}
};

/** Typical organic click-through rate for positions 1-10. Rough, used only to spot outliers. */
const CTR_CURVE = [0.28, 0.15, 0.1, 0.07, 0.05, 0.04, 0.03, 0.025, 0.02, 0.018];

export const expectedCtr = (rank: number) => CTR_CURVE[Math.max(0, Math.round(rank) - 1)] ?? 0.01;

export const isLowCtr = (page: { position: number; impressions: number; ctr: number }) =>
	page.impressions >= 100 && page.position > 0 && page.position <= 10 && page.ctr < expectedCtr(page.position) / 2;

/** Change in clicks, percent. */
export const clickChange = (clicks: number, previous: number) =>
	previous ? Math.round(((clicks - previous) / previous) * 100) : null;

/** Small pages swing too much to be judged, so they stay "Stable". */
export function trafficStatus(clicks: number, previous: number): TrafficStatus {
	const change = clickChange(clicks, previous);
	if (change !== null && change <= -30 && previous >= 10) return "Decaying";
	if ((change !== null && change >= 30 && clicks >= 10) || (!previous && clicks >= 10)) return "Rising";
	return "Stable";
}

export const isStriking = (page: Pick<PageSnapshot, "position" | "impressions">) =>
	page.position >= 5 && page.position <= 20 && page.impressions >= 100;

export const ISSUE_LABELS: Record<string, string> = {
	title_missing: "Missing title",
	title_long: "Title over 60 characters",
	description_missing: "Missing description",
	description_length: "Description under 50 or over 160 characters",
	thin_content: "Under 300 words",
	no_subheadings: "No subheadings",
	duplicate_title: "Duplicate title",
	keyword_title: "Keyword not in title",
	keyword_h1: "Keyword not in H1",
	keyword_intro: "Keyword not in first paragraph",
	image_alt: "Image without alt text",
	no_internal_links: "No internal links out",
	orphan: "Orphan page (no internal link points to it)",
	slug_long: "Slug too long",
	noindex: "Published but set to noindex",
	not_in_sitemap: "Missing from the sitemap",
	page_response: "Page response", no_h1_tag: "Missing main heading", broken_link: "Broken link",
	redirect_chain: "Redirect chain",
	canonical_error: "Canonical error",
	duplicate_content: "Duplicate content",
	no_structured_data: "No structured data",
	hreflang: "Hreflang problem",
	slow_lcp: "Slow LCP",
	slow_inp: "Slow INP",
	high_cls: "High CLS",
	low_score: "Low performance score",
	speed_unknown: "No speed data",
	generic_anchor: "Generic link text",
};

export const DEFAULT_SECTIONS = 6;
export const MAX_COMPETITORS = 3;

/** Approximate Treg list prices in USD. Actual spend is taken from each response. */
const PRICE = { serp: 0.002, page: 0.000125 };

/** Rough size of a draft job, shown before queueing. */
export const estimateDraft = (sections: number) => ({
	usd: PRICE.serp + PRICE.page * 3,
	tokens: 7_000 + sections * 4_500,
});
