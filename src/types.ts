import type { JsonMode, Provider } from "./lib/providers";

export interface Settings {
	/** DataForSEO with its own account, or through the Treg proxy. */
	dataforseoVia: "direct" | "treg";
	tregToken: string;
	dataforseoLogin: string;
	dataforseoPassword: string;
	llmProvider: Provider;
	/** From the preset, or typed for an OpenAI-compatible endpoint. */
	llmBaseUrl: string;
	llmJsonMode: JsonMode;
	llmModel: string;
	llmApiKey: string;
	targetDomain: string;
	locationCode: number;
	languageCode: string;
	draftCollection: string;
	trackedCollections: string[];
	gscServiceAccount: string;
	gscSiteUrl: string;
	/** Model for section writing. Briefs and analysis use `llmModel`. */
	writerModel: string;
	ga4PropertyId: string;
	pagespeedKey: string;
	/** Monthly caps, 0 = no cap. */
	budgetUsd: number;
	budgetTokens: number;
	digestTo: string;
	/** 0 = Sunday. -1 = off. */
	digestDay: number;
	/** Mailflare send API used for the digest. */
	mailflareUrl: string;
	mailflareKey: string;
	mailflareFrom: string;
	mailflareMailboxId: string;
	/** Brand and product names, for AI visibility. */
	brandTerms: string[];
}

export interface Keyword {
	keyword: string;
	volume: number | null;
	difficulty: number | null;
	intent: string | null;
}

export interface SerpResult {
	rank: number;
	url: string;
	domain: string;
	title: string;
}

export interface Serp {
	organic: SerpResult[];
	questions: string[];
	/** Domains cited by the AI Overview, when the page showed one. */
	aiOverview?: { domains: string[] };
}

export interface PageOutline {
	url: string;
	title: string;
	headings: { level: 1 | 2 | 3; text: string }[];
	wordCount: number | null;
}

/** Neutral block format the model returns. Converted to Portable Text or Markdown. */
export type DraftBlock =
	| { type: "heading"; level: 2 | 3; text: string }
	| { type: "paragraph"; text: string }
	| { type: "list"; ordered: boolean; items: string[] }
	| { type: "callout"; text: string };

export interface Brief {
	title: string;
	seoTitle: string;
	metaDescription: string;
	slug: string;
	intent: string;
	entities: string[];
	outline: { heading: string; points: string[] }[];
}

export interface Research {
	createdAt: string;
	seed: string;
	source: "keyword" | "competitor";
	keywords: Keyword[];
	clusters?: Cluster[];
	serp: SerpResult[];
	questions: string[];
}

export type JobStatus = "queued" | "done" | "failed";
export type JobStep = "serp" | "pages" | "brief" | "write" | "save" | "analyze";

export interface PageRef {
	title: string;
	url: string;
}

export interface Job {
	kind: "draft" | "audit";
	status: JobStatus;
	step: JobStep;
	createdAt: string;
	updatedAt: string;
	lockedUntil: number;
	attempts: number;
	keyword: string;
	cluster: Keyword[];
	serp?: Serp;
	pages?: PageOutline[];
	brief?: Brief;
	blocks?: DraftBlock[];
	section?: number;
	/** Audit target, `collection:entryId`. */
	postKey?: string;
	/** Writer options. */
	format?: ArticleFormat;
	sections?: number;
	notes?: string;
	/** Published pages offered to the model as internal link targets. */
	links?: PageRef[];
	/** Older posts that should link to the new one. Shown only, never applied. */
	linkFrom?: (PageRef & { reason: string })[];
	/** Saved draft, once written. */
	draft?: { collection: string; id: string };
	result?: string;
	error?: string;
}

export type TrafficStatus = "Rising" | "Stable" | "Decaying";

export interface RankPoint {
	date: string;
	position: number | null;
}

export interface IndexState {
	indexed: boolean;
	coverage: string;
	googleCanonical: string;
	userCanonical: string;
	lastCrawl: string;
}

/** One published post: its keyword, optional daily rank tracking and index status. */
export interface TrackedPost {
	collection: string;
	entryId: string;
	title: string;
	slug: string;
	url: string;
	keyword: string;
	/** Set once the keyword was chosen by a person, so the GSC sync leaves it alone. */
	keywordManual?: boolean;
	/** Daily rank check, opted in per keyword. Billed. */
	tracking?: boolean;
	position: number | null;
	delta7: number | null;
	delta30: number | null;
	history: RankPoint[];
	/** Whether the SERP showed an AI Overview, and whether it cited us. */
	aiOverview?: { present: boolean; cited: boolean };
	/** Standard queue task waiting to be collected. Empty when none. */
	taskId?: string;
	taskPostedAt?: string;
	index?: IndexState;
	/** Empty string until the first inspection, so it sorts first. */
	inspectedAt: string;
	createdAt: string;
	/** Empty string until the first check, so it sorts first. */
	lastCheckedAt: string;
	contentChangedAt?: string;
	lastError?: string;
}

export interface QueryStats {
	query: string;
	clicks: number;
	impressions: number;
	position: number;
}

export interface Ga4Stats {
	sessions: number;
	engagementRate: number;
	keyEvents: number;
}

/** Search Console and GA4 snapshot for one URL, last 28 days against the 28 before. */
export interface PageSnapshot {
	path: string;
	url: string;
	clicks: number;
	impressions: number;
	ctr: number;
	position: number;
	prevClicks: number;
	prevImpressions: number;
	/** Change in clicks, percent. Null without earlier clicks. */
	change: number | null;
	status: TrafficStatus;
	topQuery: string;
	/** Top 50 by clicks. */
	queries: QueryStats[];
	ga4?: Ga4Stats;
	updatedAt: string;
}

export interface QuerySnapshot extends QueryStats {
	ctr: number;
	bestPath: string;
	/** Other pages competing for this query. Empty when there is no cannibalization. */
	competing: string[];
	updatedAt: string;
}

/** GA4 page views per day. */
export interface PageViews {
	property: string;
	daily: { date: string; views: number }[];
}

export interface DailyTotal {
	date: string;
	clicks: number;
	impressions: number;
	ctr: number;
	position: number;
}

export type HealthLevel = "onpage" | "crawl" | "speed";

export interface Issue {
	level: HealthLevel;
	type: string;
	url: string;
	collection?: string;
	entryId?: string;
	title: string;
	detail: string;
	severity: "error" | "warning";
	firstSeen: string;
}

export interface HealthSummary {
	updatedAt: string;
	/** 0-100. */
	score: number;
	pages: number;
	counts: Record<string, number>;
	note?: string;
}

/** DataForSEO spend and LLM tokens for one month. Money is in millionths of a dollar. */
export interface Spend {
	month: string;
	microUsd: number;
	tokens: number;
}

/** One published page and the internal pages it links to. */
export interface LinkNode {
	path: string;
	title: string;
	collection: string;
	id: string;
	out: string[];
}

export interface Cluster {
	name: string;
	intent: string | null;
	keywords: Keyword[];
}

export interface AiVisibility {
	updatedAt: string;
	rows: { name: string; mentions: number; searchVolume: number; platforms: Record<string, number> }[];
}

export interface Proposal {
	createdAt: string;
	keyword: string;
	summary: string;
	missing: { heading: string; reason: string; blocks: DraftBlock[] }[];
	outdated: { section: string; reason: string }[];
	title: string;
	metaDescription: string;
}

export interface Guideline {
	createdAt: string;
	text: string;
}

export interface MonthMetrics {
	/** `YYYY-MM` */
	month: string;
	/** Estimated organic visits per month. */
	traffic: number;
	keywords: number;
	/** Estimated cost of the same traffic as paid ads, USD. */
	value: number;
	positions: { top3: number; top10: number; top20: number; top50: number; top100: number };
}

export interface Overview {
	domain: string;
	updatedAt: string;
	history: MonthMetrics[];
}

export interface Competitor {
	domain: string;
	updatedAt: string;
	history: MonthMetrics[];
	commonCount: number;
	gapCount: number;
	gap: Keyword[];
	common: Keyword[];
}

export type ArticleFormat = "article" | "how-to" | "comparison" | "list";
