import type { JsonMode, Provider } from "./lib/providers";
import type { ImageSettings } from "./lib/image-provider-types";
import type { WeeklyQueueSlot } from "./lib/queue-schedule-types";

export interface Settings extends ImageSettings {
  // A CMS search worker can supply measured reports without a direct Google credential.
	reportDate?: string;
	analyticsDate?: string;
	analyticsStatus?: string;
	speedWorkerDate?: string;
	digestTransport?: boolean;
	/** Token for Treg SEO data requests. */
	tregToken: string;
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
	/** Backlink data, off unless turned on: it is billed separately. */
	backlinks: boolean;
	/** Most ranked keywords fetched per refresh. Billed per row. */
	keywordLimit: number;
	/** UTC hour when Overview, Keywords, Audit and the other stored numbers refresh. Default 1. */
	numbersHour: number;
	/** How often those numbers refresh. Default daily. */
	numbersFrequency: "daily" | "weekly";
	/** Weekday for a weekly refresh. 0 = Sunday. Default Monday. */
	numbersWeekday: number;
}

export interface Keyword {
	keyword: string;
	volume: number | null;
	difficulty: number | null;
	intent: string | null;
	/** Cost per click in USD, from keyword research. */
	cpc?: number | null;
	/** Monthly searches of the last 12 months, oldest first. */
	trend?: { month: string; volume: number }[];
	/** Whether Google shows an AI Overview for it. */
	aiOverview?: boolean;
}

export type CitedFeature = "ai_overview" | "featured_snippet";

/** One keyword from Treg: what we rank for, or the metrics of a Search Console query. */
export interface KeywordRecord extends Keyword {
	cpc: number | null;
	/** Null when Treg does not report us ranking for it. */
	position: number | null;
	/** Position at the refresh before, to show movement. */
	previousPosition: number | null;
	url: string;
	/** Estimated monthly visits. */
	traffic: number | null;
	/** Result types seen on that results page. */
	features: string[];
	/** Features on that page that show or cite our site. */
	citedIn: CitedFeature[];
	updatedAt: string;
}

/** A keyword idea near our topics that we do not rank for. */
export interface Idea extends Keyword {
	pillar: string;
}

export interface Ideas {
	updatedAt: string;
	items: Idea[];
}

/** What the site analysis found. Editable. */
export interface SiteProfile {
	updatedAt: string;
	/** Empty until a person confirms or edits it. */
	reviewedAt: string;
	/** Published entries read by the analysis. */
	entries: number;
	summary: string;
	audience: string;
	products: string[];
	pillars: string[];
	brandTerms: string[];
	seedKeywords: string[];
	competitors: string[];
}

export type Band = 0 | 1 | 2 | 3 | 4;

/** Keyword counts per position band (1-3, 4-10, 11-20, 21-50, 51+) for one month and source. */
export interface HistoryRow {
	/** `YYYY-MM` */
	month: string;
	source: "gsc" | "dfs";
	bands: [number, number, number, number, number];
	keywords: number;
	/** Clicks over 28 days (gsc) or estimated monthly visits (dfs). */
	traffic: number;
}

export interface KeywordList {
	id: string;
	name: string;
	createdAt: string;
	keywords: Keyword[];
}

export interface PromptCheck {
	checkedAt: string;
	/** Whether an AI answer was shown at all. */
	answered: boolean;
	cited: boolean;
	/** Domains the answer cites. */
	domains: string[];
	error?: string;
}

export type Engine = "google" | "chatgpt";

/** A question buyers ask, checked in AI answers. */
export interface Prompt {
	id: string;
	text: string;
	createdAt: string;
	google?: PromptCheck;
	chatgpt?: PromptCheck;
	/** When a run claimed each check, so overlapping runs do not pay twice. */
	claimed?: Partial<Record<Engine, number>>;
}

export interface Prompts {
	/** Set by the first manual check; the monthly refresh only runs after it. */
	auto: boolean;
	items: Prompt[];
}

export interface Backlinks {
	domain: string;
	updatedAt: string;
	summary: { rank: number; backlinks: number; referringDomains: number; broken: number } | null;
	domains: { domain: string; rank: number; backlinks: number; firstSeen: string }[];
	/** Title, rank and surrounding words are missing from data fetched before they were kept. */
	links: { from: string; to: string; domain: string; anchor: string; firstSeen: string; title?: string; rank?: number | null; before?: string; after?: string }[];
	/** Newest first. Missing from data fetched before it was kept. */
	recent?: Backlinks["links"];
	broken: { from: string; to: string; status: number }[];
	anchors: { anchor: string; backlinks: number; domains: number }[];
	monthly: { month: string; newDomains: number; lostDomains: number; newLinks: number; lostLinks: number }[];
	/** Domains linking to two or more competitors and not to us. */
	intersect: { domain: string; rank: number; competitors: string[] }[];
	/** Sections the connection could not provide, with the reason. */
	unavailable: Record<string, string>;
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
	| { type: "callout"; text: string }
	| import("./lib/draft-image-types").DraftImagePlaceholder;

export interface Brief {
	title: string;
	seoTitle: string;
	metaDescription: string;
	slug: string;
	intent: string;
	entities: string[];
	/** What this article adds that ranking pages do not. */
	uniqueAngle?: string;
	outline: {
		heading: string;
		points: string[];
		format?: string;
		keywordHint?: string;
		evidence?: import("./services/writer-types").WriterEvidence[];
	}[];
}

export interface Research {
	createdAt: string;
	seed: string;
	source: "keyword" | "competitor";
	keywords: Keyword[];
	clusters?: Cluster[];
	serp: SerpResult[];
	questions: string[];
	/** Domains the AI Overview of the seed keyword cites. */
	aiOverview?: { domains: string[] };
}

export type JobStatus = "queued" | "done" | "failed" | "brief_ready";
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
	processing?: boolean;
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
	/** Sources shown with the brief. */
	sources?: PageRef[];
	holdBrief?: boolean;
	/** Writer options. */
	format?: ArticleFormat;
	imagePrompts?: boolean;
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

/** One article or refresh waiting for a slot. */
export interface QueueItem {
	id: string;
	keyword: string;
	/** Related keywords a new article also covers. */
	cluster: string[];
	/** Tracked post to refresh. Empty for a new article. */
	postKey: string;
	addedAt: string;
	/** Reserved UTC start time. Null keeps a returned item in the queue until it is assigned again. */
	scheduledAt?: number | null;
	/** Estimated extra clicks a month, and the intent, kept to learn from the result. */
	gain?: number | null;
	intent?: string | null;
	/** Added by the autopilot, not by a person. */
	auto?: boolean;
}

export interface ContentQueue {
	paused: boolean;
	/** Weekdays with a slot, 0 = Sunday. Empty = off. */
	days: number[];
	/** Hour of each slot, UTC. */
	hour: number;
	/** Absent on queues that still use the original weekday and hour settings. */
	weeklySlots?: WeeklyQueueSlot[];
	/** Time zone of the weekly wall-clock times. Existing schedules default to UTC. */
	scheduleTimeZone?: string;
	format: ArticleFormat;
	formats?: ArticleFormat[];
	formatCursor?: number;
	sections: number;
	/** Fill the queue from the best opportunities when it holds fewer than `fillBelow`. */
	autoFill: boolean;
	autoResearch?: boolean;
	fillBelow: number;
	/** Publish drafts that pass the checks, after `holdHours`, at most `maxPerWeek` a week. */
	autoPublish: boolean;
	holdHours: number;
	maxPerWeek: number;
	/** Queue a refresh for published posts that earn nothing, and apply its proposal. */
	autoRefresh: boolean;
	/** Newest slot handled, in milliseconds. */
	lastSlot: number;
	items: QueueItem[];
	/** Newest first. `jobId` is empty when the job could not be started. */
	sent: (QueueItem & { startedAt: string; jobId: string; error: string })[];
}

/** What a post earned some weeks after it was published. */
export interface OutcomeCheck {
	day: 28 | 56;
	at: string;
	clicks: number;
	impressions: number;
	position: number | null;
	weak: boolean;
}

export type AutoState = "writing" | "ready" | "blocked" | "published" | "failed";

/** A draft the queue started, followed until its results are read. */
export interface AutoPost {
	/** Id of the writer job. */
	id: string;
	keyword: string;
	intent: string | null;
	gain: number | null;
	startedAt: string;
	state: AutoState;
	collection: string;
	entryId: string;
	/** Why it is blocked or failed. */
	reasons: string[];
	/** When the draft passed or failed its first check. */
	readyAt: string;
	publishedAt: string;
	/** Published by the autopilot, not by a person. */
	byAutopilot: boolean;
	checks: OutcomeCheck[];
	/** The refresh queued for it, once it was weak. */
	refreshJobId: string;
	refreshQueued: boolean;
	refreshApplied: boolean;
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
	/** Clicks over a 28-day window six months ago. */
	oldClicks?: number;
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
	/** The 28 days before. Zero position when the query was not seen then. */
	prevClicks?: number;
	prevPosition?: number;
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

/** Treg spend and LLM tokens for one month. Money is in millionths of a dollar. */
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
	updatedAt?: string;
}

/** A page that mentions another page's top query without linking to it. */
export interface LinkIdea {
	from: string;
	to: string;
	query: string;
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
	common: SharedKeyword[];
}

/** A keyword both domains rank for, with each position. */
export interface SharedKeyword extends Keyword {
	theirs?: number | null;
	ours?: number | null;
}

export type ArticleFormat = "article" | "how-to" | "comparison" | "list";

/** One rule-based answer-readiness check of a page. */
export interface AeoCheck {
	id: string;
	label: string;
	ok: boolean;
	/** Share of the score this check carries. */
	weight: number;
	/** What to do when it fails. */
	tip: string;
}

/** What the on-page audit read from one published entry, kept for the Content and Pages views. */
export interface ContentInfo {
	path: string;
	collection: string;
	id: string;
	title: string;
	seoTitle: string;
	description: string;
	words: number;
	headings: { level: number; text: string }[];
	internalLinks: number;
	updatedAt: string;
	/** Rule-based estimate, 0 to 100. */
	aeoScore: number;
	aeo: AeoCheck[];
}

export type Sentiment = "positive" | "neutral" | "negative";
export type MentionKind = "review" | "question" | "recommendation" | "discussion";

/** A web page that mentions the brand, from Treg Content Analysis. */
export interface Mention {
	url: string;
	domain: string;
	platform: string;
	title: string;
	author: string;
	/** Text around the mention. */
	snippet: string;
	/** ISO date; the fetch date when the page has none. */
	publishedAt: string;
	sentiment: Sentiment;
	/** The model's own probability of that sentiment, 0 to 1. */
	confidence: number;
	kind: MentionKind;
	/** Brand terms found in the text. */
	terms: string[];
	/** Treg rank of the page, 0 to 1000. */
	rank: number;
	fetchedAt: string;
}

export interface MentionFlags {
	read?: boolean;
	saved?: boolean;
	ignored?: boolean;
}
