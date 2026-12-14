/** Google APIs: Search Console, URL Inspection and GA4 through a service account; PageSpeed and CrUX with an API key. */
import type { PluginContext } from "emdash";
import { requestJson, ServiceError } from "../lib/http";
import type { IndexState, PageViews, Settings } from "../types";

const GSC = "Search Console";
const GA4 = "GA4";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPES = ["https://www.googleapis.com/auth/webmasters.readonly", "https://www.googleapis.com/auth/analytics.readonly"];

export const gscEnabled = (s: Settings) => Boolean(s.gscServiceAccount && s.gscSiteUrl);
export const ga4Enabled = (s: Settings) => Boolean(s.gscServiceAccount && s.ga4PropertyId);

/** A day as `YYYY-MM-DD`, `ago` days back. */
export const daysAgo = (ago: number, from = Date.now()) => new Date(from - ago * 86_400_000).toISOString().slice(0, 10);

const base64url = (data: Uint8Array | string) => {
	const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
	return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

async function signedAssertion(json: string): Promise<string> {
	let account: { client_email?: string; private_key?: string };
	try {
		account = JSON.parse(json);
	} catch {
		throw new ServiceError("Google", "service account setting is not valid JSON");
	}
	if (!account.client_email || !account.private_key) {
		throw new ServiceError("Google", "service account JSON lacks client_email or private_key");
	}
	const pem = account.private_key.replace(/-----[^-]+-----|\s/g, "");
	const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
	const algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
	const key = await crypto.subtle.importKey("pkcs8", der, algorithm, false, ["sign"]);
	const issued = Math.floor(Date.now() / 1000);
	const unsigned = `${base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${base64url(
		JSON.stringify({ iss: account.client_email, scope: SCOPES.join(" "), aud: TOKEN_URL, iat: issued, exp: issued + 3600 }),
	)}`;
	const signature = await crypto.subtle.sign(algorithm, key, new TextEncoder().encode(unsigned));
	return `${unsigned}.${base64url(new Uint8Array(signature))}`;
}

/** Fetch one access token, then reuse it for the calls in this invocation. */
export async function googleToken(ctx: PluginContext, s: Settings): Promise<string> {
	const body = await requestJson<{ access_token: string }>(
		ctx,
		"Google",
		TOKEN_URL,
		{
			method: "POST",
			headers: { "Content-Type": "application/x-www-form-urlencoded" },
			body: new URLSearchParams({
				grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
				assertion: await signedAssertion(s.gscServiceAccount),
			}).toString(),
		},
		{ timeoutMs: 8_000 },
	);
	return body.access_token;
}

const authorized = (token: string, body: unknown): RequestInit => ({
	method: "POST",
	headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
	body: JSON.stringify(body),
});

export interface SearchRow {
	keys: string[];
	clicks: number;
	impressions: number;
	ctr: number;
	position: number;
}

export async function searchAnalytics(
	ctx: PluginContext,
	s: Settings,
	token: string,
	query: { startDate: string; endDate: string; dimensions: ("page" | "query" | "date")[]; rowLimit?: number },
): Promise<SearchRow[]> {
	const body = await requestJson<{ rows?: SearchRow[] }>(
		ctx,
		GSC,
		`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(s.gscSiteUrl)}/searchAnalytics/query`,
		authorized(token, { rowLimit: 5_000, ...query }),
		{ timeoutMs: 15_000, retries: 1 },
	);
	return body.rows ?? [];
}

export async function inspectUrl(ctx: PluginContext, s: Settings, token: string, url: string): Promise<IndexState> {
	const body = await requestJson<{
		inspectionResult?: {
			indexStatusResult?: {
				verdict?: string;
				coverageState?: string;
				googleCanonical?: string;
				userCanonical?: string;
				lastCrawlTime?: string;
			};
		};
	}>(
		ctx,
		GSC,
		"https://searchconsole.googleapis.com/v1/urlInspection/index:inspect",
		authorized(token, { inspectionUrl: url, siteUrl: s.gscSiteUrl }),
		{ timeoutMs: 15_000 },
	);
	const status = body.inspectionResult?.indexStatusResult ?? {};
	return {
		indexed: status.verdict === "PASS",
		coverage: status.coverageState ?? "Unknown",
		googleCanonical: status.googleCanonical ?? "",
		userCanonical: status.userCanonical ?? "",
		lastCrawl: status.lastCrawlTime ?? "",
	};
}

interface GaRow {
	dimensionValues?: { value: string }[];
	metricValues: { value: string }[];
}

async function ga4Report(ctx: PluginContext, s: Settings, token: string, method: "runReport" | "runRealtimeReport", query: unknown) {
	const body = await requestJson<{ rows?: GaRow[] }>(
		ctx,
		GA4,
		`https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(s.ga4PropertyId)}:${method}`,
		authorized(token, query),
		{ timeoutMs: 15_000, retries: 1 },
	);
	return body.rows ?? [];
}

/** Page views from all channels up to yesterday, with enough history for two 365-day periods. */
export async function ga4PageViews(ctx: PluginContext, s: Settings, token: string): Promise<PageViews> {
	const rows = await ga4Report(ctx, s, token, "runReport", {
		dateRanges: [{ startDate: daysAgo(730), endDate: daysAgo(1) }],
		dimensions: [{ name: "date" }],
		metrics: [{ name: "screenPageViews" }],
		orderBys: [{ dimension: { dimensionName: "date" } }],
	});
	return {
		property: s.ga4PropertyId,
		daily: rows.map((row) => ({
			// GA4 writes dates as YYYYMMDD.
			date: (row.dimensionValues?.[0]?.value ?? "").replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3"),
			views: Number(row.metricValues[0]?.value) || 0,
		})),
	};
}

/** Users active in the last 30 minutes. */
export async function ga4LiveUsers(ctx: PluginContext, s: Settings, token: string): Promise<number> {
	const [row] = await ga4Report(ctx, s, token, "runRealtimeReport", { metrics: [{ name: "activeUsers" }] });
	return Number(row?.metricValues[0]?.value) || 0;
}

/** Organic search sessions per landing page, last 28 days. */
export async function ga4LandingPages(ctx: PluginContext, s: Settings, token: string, limit = 1_000) {
	const body = await requestJson<{ rows?: { dimensionValues: { value: string }[]; metricValues: { value: string }[] }[] }>(
		ctx,
		GA4,
		`https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(s.ga4PropertyId)}:runReport`,
		authorized(token, {
			dateRanges: [{ startDate: daysAgo(28), endDate: daysAgo(1) }],
			dimensions: [{ name: "landingPage" }],
			metrics: [{ name: "sessions" }, { name: "engagementRate" }, { name: "keyEvents" }],
			dimensionFilter: {
				filter: { fieldName: "sessionDefaultChannelGroup", stringFilter: { value: "Organic Search" } },
			},
			orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
			limit,
		}),
		{ timeoutMs: 20_000, retries: 1 },
	);
	return (body.rows ?? []).map((row) => ({
		path: row.dimensionValues[0]?.value ?? "",
		sessions: Number(row.metricValues[0]?.value) || 0,
		engagementRate: Number(row.metricValues[1]?.value) || 0,
		keyEvents: Number(row.metricValues[2]?.value) || 0,
	}));
}

export interface Vitals {
	/** "field" is real users (CrUX), "lab" is a Lighthouse run. */
	source: "field" | "lab";
	lcp: number | null;
	inp: number | null;
	cls: number | null;
	score: number | null;
}

/** Field data for one URL. Null when Chrome has too little traffic for it. */
export async function cruxVitals(ctx: PluginContext, s: Settings, url: string): Promise<Vitals | null> {
	try {
		const body = await requestJson<{ record?: { metrics?: Record<string, { percentiles?: { p75?: number | string } }> } }>(
			ctx,
			"CrUX",
			"https://chromeuxreport.googleapis.com/v1/records:queryRecord",
			{
				method: "POST",
				headers: { "X-goog-api-key": s.pagespeedKey, "Content-Type": "application/json" },
				body: JSON.stringify({ url, formFactor: "PHONE" }),
			},
			{ timeoutMs: 8_000 },
		);
		const metric = (name: string) => {
			const value = body.record?.metrics?.[name]?.percentiles?.p75;
			return value === undefined ? null : Number(value);
		};
		const vitals: Vitals = {
			source: "field",
			lcp: metric("largest_contentful_paint"),
			inp: metric("interaction_to_next_paint"),
			cls: metric("cumulative_layout_shift"),
			score: null,
		};
		return vitals.lcp === null && vitals.inp === null && vitals.cls === null ? null : vitals;
	} catch (error) {
		if (error instanceof ServiceError && error.status === 404) return null;
		throw error;
	}
}

export async function labVitals(ctx: PluginContext, s: Settings, url: string): Promise<Vitals> {
	const query = new URLSearchParams({ url, category: "performance", strategy: "mobile" });
	const body = await requestJson<{
		lighthouseResult?: {
			categories?: { performance?: { score?: number | null } };
			audits?: Record<string, { numericValue?: number }>;
		};
	}>(
		ctx,
		"PageSpeed",
		`https://pagespeedonline.googleapis.com/pagespeedonline/v5/runPagespeed?${query}`,
		{ headers: { "X-goog-api-key": s.pagespeedKey } },
		{ timeoutMs: 24_000 },
	);
	const audits = body.lighthouseResult?.audits ?? {};
	const score = body.lighthouseResult?.categories?.performance?.score;
	return {
		source: "lab",
		lcp: audits["largest-contentful-paint"]?.numericValue ?? null,
		inp: null,
		cls: audits["cumulative-layout-shift"]?.numericValue ?? null,
		score: typeof score === "number" ? Math.round(score * 100) : null,
	};
}
