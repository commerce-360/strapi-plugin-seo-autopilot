/** Data each admin page receives from the `view` route. */
import type { backlinkActivity } from "./lib/backlink-activity";
import type { FolderTotal, IntentTotal, KeywordRow, PageTotal } from "./lib/keywords";
import type { AuditArchive } from "./lib/audit-types";
import type { Opportunity, OpportunityList } from "./lib/rules";
import type { PublishedCalendarPost } from "./lib/queue-schedule-types";
import type { ResearchHistoryPage, SavedResearch } from "./research-history-types";
import type { Topic } from "./services/research";
import type { QueueKeywordMetrics } from "./services/queue-types";
import type { TaskStatus } from "./services/scheduler";
import type { TaskName } from "./services/schedules";
import type {
	AiVisibility,
	Backlinks,
	Competitor,
	DailyTotal,
	Guideline,
	HealthLevel,
	HealthSummary,
	HistoryRow,
	Issue,
	Job,
	KeywordList,
	LinkNode,
	Overview,
	PageSnapshot,
	PageViews,
	Prompt,
	QuerySnapshot,
	Research,
	Settings,
	SiteProfile,
	Spend,
	TrackedPost,
	AutoPost,
	ContentQueue,
	AeoCheck,
	IndexState,
	Mention,
	MentionFlags,
	QueryStats,
	RankPoint,
	TrafficStatus,
} from "./types";

export interface Suggestion {
	keyword: string;
	from: "Brand" | "Product" | "Opportunity" | "Search Console";
	/** Relevance to the site, 0 to 100. Null until rated. */
	score: number | null;
	volume: number | null;
	traffic: number | null;
	difficulty: number | null;
	intent: string | null;
}

export type Row<T> = { id: string; data: T };

export type JobSummary = Omit<Job, "serp" | "pages" | "blocks" | "cluster">;

export type SecretKey = "tregToken" | "llmApiKey" | "imageApiKey" | "gscServiceAccount" | "pagespeedKey" | "mailflareKey";

export type Health = Record<HealthLevel, HealthSummary | null>;

export type Tasks = Partial<Record<TaskName, TaskStatus>>;

export type StepId = "connect" | "google" | "analyze" | "competitors" | "track";

/** One step of the setup guide. */
export interface Step {
	id: StepId;
	label: string;
	optional: boolean;
	done: boolean;
	/** Optional and moved past without completing it. */
	skipped: boolean;
}

export interface Rate {
	checked: number;
	answered: number;
	cited: number;
}

export interface CitedDomain {
	domain: string;
	answers: number;
}

export type CompetitorSummary = Pick<Competitor, "domain" | "history" | "commonCount" | "gapCount">;

export interface LinkedPage extends Pick<LinkNode, "path" | "title" | "collection" | "id"> {
	/** Other audited pages linking to it. */
	inbound: number;
}

export interface Insight {
	tone: "success" | "info" | "warning";
	title: string;
	text: string;
	/** Plugin page to open, with an optional hash. */
	page?: string;
	link?: string;
}

export type MentionRow = Mention & { id: string; flags: MentionFlags };

export interface QueryRow extends KeywordRow {
	/** Whether an AI Overview citing us is known for it. Null without Treg data. */
	ai: "cited" | "shown" | "none" | null;
}

export interface PageRow {
	measured: boolean;
	path: string;
	url: string;
	title: string;
	type: string;
	clicks: number;
	impressions: number;
	ctr: number;
	position: number;
	prevClicks: number;
	change: number | null;
	status: TrafficStatus;
	topQuery: string;
	queries: QueryStats[];
	/** Ranking keywords known for this page. */
	keywords: number;
	/** Keywords of the page where an AI Overview cites us. */
	aiCitations: number;
	issues: Pick<Issue, "type" | "title" | "detail" | "severity" | "level">[];
	index?: IndexState;
	recommendations: { title: string; detail: string }[];
	/** From the audit; absent until it ran or for pages that are not entries. */
	entry?: { collection: string; id: string };
	seoTitle?: string;
	description?: string;
	words?: number;
	headings?: { level: number; text: string }[];
	internalLinks?: number;
}

export interface ContentRow {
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
	/** Fixed rule score from the on-page audit, null until it ran. */
	seoScore: number | null;
	aeoScore: number;
	aeo: AeoCheck[];
	issues: PageRow["issues"];
	clicks: number | null;
	position: number | null;
	keyword: string;
	/** `collection:id`, for the Writer's refresh. */
	postKey: string;
}

export interface Views {
	home: {
 reports?:import('../strapi/server/config').ReportSummary[];
		setupFinished: boolean;
		gsc: boolean;
		syncedAt: string;
		targetDomain: string;
		daily: DailyTotal[];
		history: HistoryRow[];
		/** Keywords with Treg result data: how many show an AI Overview, and how many of those cite us. */
		ai: { known: number; shown: number; cited: number };
		topQueries: QueryRow[];
		queryOpportunities: OpportunityList[];
		insights: Insight[];
		mentions: { total: number; positive: number; neutral: number; negative: number; recent: MentionRow[]; configured: boolean; /** Publish dates, for the change against the previous period. */ dates: string[] };
	};
	rankings: {
		pilot?: import("../strapi/server/config").Pilot | null;
		reports?:import('../strapi/server/config').ReportSummary[];
		intents: IntentTotal[];
		gsc: boolean;
		syncedAt: string;
		refreshedAt: string;
		rows: KeywordRow[];
		daily: DailyTotal[];
		history: HistoryRow[];
		/** Tracked keywords with their daily rank history. */
		tracked: { keyword: string; position: number | null; history: RankPoint[] }[];
		/** Our other pages ranking for the same query. */
		competing: Record<string, string[]>;
		locationCode: number;
		languageCode: string;
		hasDfs: boolean;
	};
	sitePages: {
		reports?:import('../strapi/server/config').ReportSummary[];
		gsc: boolean;
		syncedAt: string;
		daily: DailyTotal[];
		pages: PageRow[];
		/** Entries read by the on-page audit, and how many Google reports indexed. */
		audited: number;
		indexed: { yes: number; no: number; pending: number };
	};
	content: {
		guidelines: Row<Guideline>[];
		auditedAt: string;
		items: ContentRow[];
		opportunities: Opportunity[];
		/** Rule rows about pages that lose clicks, are stale or earn little. */
		updates: number;
	};
	comments: {
		hasDfs: boolean;
		terms: string[];
		refreshedAt: string;
		mentions: MentionRow[];
		hasLlm: boolean;
	};
	overview: {
		/** False until the setup guide is finished or exited once. */
		setupFinished: boolean;
		profile: SiteProfile | null;
		/** Posts published since the site was analyzed, when enough to suggest analyzing again. */
		newPosts: number;
		targetDomain: string;
		health: Health;
		issues: { errors: number; warnings: number };
		keywords: {
			/** Where the totals come from. Null without data. */
			source: "gsc" | "dfs" | null;
			total: number;
			/** Clicks over 28 days (gsc) or estimated monthly visits (dfs). */
			traffic: number;
			history: HistoryRow[];
			up: KeywordRow[];
			down: KeywordRow[];
			intents: IntentTotal[];
		};
		ai: {
			tracked: Rate;
			google: Rate;
			chatgpt: Rate;
			domains: CitedDomain[];
		};
		competitors: CompetitorSummary[];
		domain: Overview | null;
		/** Undefined while backlinks are off, null before the first refresh. */
		backlinks?: Pick<Backlinks, "summary" | "monthly" | "updatedAt"> | null;
		opportunities: OpportunityList[];
	};
	setup: {
		steps: Step[];
		finished: boolean;
		settings: Views["settings"];
		profile: SiteProfile | null;
		competitors: Views["competitors"];
		/** Keywords worth tracking or writing about. */
		suggestions: Suggestion[];
		tracked: string[];
	};
	opportunities: {
		pilot?: import("../strapi/server/config").Pilot | null;
		lists: OpportunityList[];
		gsc: boolean;
		keywordsAt: string;
		auditAt: string;
		/** Ideas and competitor keywords hidden until they have a relevance score. */
		unscored: number;
	};
	keywords: {
		gsc: boolean;
		rows: KeywordRow[];
		/** Relevance of each keyword to the site, 0 to 100. Missing until rated. */
		scores: Record<string, number>;
		pages: PageTotal[];
		folders: FolderTotal[];
		history: HistoryRow[];
		posts: Row<TrackedPost>[];
		tasks: Tasks;
		refreshedAt: string;
		research: Row<Research> | null;
		topics: Topic[];
		pillars: string[];
		lists: KeywordList[];
		targetDomain: string;
		locationCode: number;
		languageCode: string;
	};
	researchHistory: ResearchHistoryPage;
	savedResearch: SavedResearch | null;
	competitors: {
		pilot?: import("../strapi/server/config").Pilot | null;
		competitors: Competitor[];
		domain: Overview | null;
		suggested: { domain: string; shared: number | null; score: number | null; traffic: number | null }[];
		ranks: Record<string, number>;
		/** Closeness of each domain, 0 to 100. Missing until rated. */
		scores: Record<string, number>;
		targetDomain: string;
		/** Null while backlinks are off. */
		intersect: Backlinks["intersect"] | null;
	};
	visibility: {
		prompts: Prompt[];
		auto: boolean;
		google: Rate;
		chatgpt: Rate;
		domains: CitedDomain[];
		mentions: AiVisibility | null;
		targetDomain: string;
		hasProfile: boolean;
		tasks: Tasks;
	};
	backlinks: {
		enabled: boolean;
		data: Backlinks | null;
	};
	/** Null when GA4 is not set up. */
	live: { users: number | null };
	performance: {
 worker: boolean;
 reports?:import('../strapi/server/config').ReportSummary[];
		gsc: boolean;
		ga4: boolean;
		analyticsWorker?: boolean;
		landingMetrics?: NonNullable<import("./lib/worker").ProviderReport["analytics"]>["landings"];
		syncedAt: string;
		views: PageViews["daily"] | null;
		daily: DailyTotal[];
		/** Queries by average position band. */
		bands: number[];
		domain: Overview | null;
		pages: PageSnapshot[];
		queries: QuerySnapshot[];
		posts: Row<TrackedPost>[];
		guidelines: Row<Guideline>[];
		tasks: Tasks;
	};
	queue: {
		queue: ContentQueue;
		/** Drafts the queue started, newest first. */
		posts: AutoPost[];
		/** What published posts of each intent earned against their estimate. */
		weights: Record<string, number>;
		/** Upcoming configured slot times. */
		slots: number[];
		/** Calendar times by waiting item ID, including reserved and automatic slots. */
		assignments: Record<string, number>;
		/** Jobs of the recently started items, by job id. */
		jobs: Record<string, Pick<Job, "status" | "draft" | "result" | "error">>;
	};
	calendarQueue: Views["queue"] & { keywordMetrics: Record<string, QueueKeywordMetrics> };
	calendarHistory: { posts: PublishedCalendarPost[]; truncated: boolean };
	writer: {
		jobs: Row<JobSummary>[];
		waiting: ContentQueue["items"];
		started?: Pick<ContentQueue["sent"][number], "jobId" | "error">;
		spend: Spend;
		budgetUsd: number;
		budgetTokens: number;
		/** Posts a refresh audit can be queued for. */
		posts: { id: string; title: string; keyword: string }[];
		hasProfile: boolean;
	};
	health: {
		audit: { domain: string; archive: AuditArchive; legacy: HealthSummary | null; currentIssues: boolean };
		summaries: Health;
		issues: Row<Issue>[];
		tasks: Tasks;
		speedWorker?:boolean;
		speedFailed?:boolean;
		inspectionSource: "direct" | "worker" | "unconfigured";
		inspected: { indexed: number; notIndexed: number; pending: number };
		links: { most: LinkedPage[]; orphans: LinkedPage[] };
	};
	settings: {
		managed?: string[];
		manualTreg?: boolean;
		links?: Record<string,string>;
		weekly?: { week: string; generatedAt: string; text: string } | null;
		subscribed?: boolean;
		providerConfigError?:boolean;
		values: Omit<Settings, SecretKey>;
		saved: Record<SecretKey, boolean>;
		spend: Spend;
		numbersNextRun: string | null;
	};
	siteProfile: { profile: SiteProfile | null; newPosts: number };
	activity: { tasks: Tasks; backlinkFailures: ReturnType<typeof backlinkActivity> };
	/** What the top bar needs to know. */
	keywordStatus: { saved: string[]; queued: string[] };
	nav: { backlinks: boolean; /** Mentions not yet read. */ unread: number };
}

export type ViewName = keyof Views;
