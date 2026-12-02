/** Data each admin page receives from the `view` route. */
import type { FolderTotal, IntentTotal, KeywordRow, PageTotal } from "./lib/keywords";
import type { OpportunityList } from "./lib/rules";
import type { Topic } from "./services/research";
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
} from "./types";

export interface Suggestion {
	keyword: string;
	from: "Brand" | "Product" | "Opportunity" | "Search Console";
	/** Relevance to the site, 0 to 100. Null until rated. */
	score: number | null;
}

export type Row<T> = { id: string; data: T };

export type JobSummary = Omit<Job, "serp" | "pages" | "blocks" | "cluster">;

export type SecretKey = "dataforseoLogin" | "dataforseoPassword" | "tregToken" | "llmApiKey" | "gscServiceAccount" | "pagespeedKey" | "mailflareKey";

export type Health = Record<HealthLevel, HealthSummary | null>;

export type Tasks = Partial<Record<TaskName, TaskStatus>>;

export type StepId = "connect" | "google" | "analyze" | "review" | "competitors" | "track";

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

export interface Views {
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
	competitors: {
		competitors: Competitor[];
		domain: Overview | null;
		suggested: { domain: string; shared: number | null; score: number | null }[];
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
		/** Connected with a DataForSEO account, which needs a backlinks subscription. */
		direct: boolean;
		data: Backlinks | null;
	};
	/** Null when GA4 is not set up. */
	live: { users: number | null };
	performance: {
		gsc: boolean;
		ga4: boolean;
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
		/** Upcoming slot times, one per queued item and at least one. */
		slots: number[];
		/** Jobs of the recently started items, by job id. */
		jobs: Record<string, Pick<Job, "status" | "draft" | "result" | "error">>;
	};
	writer: {
		jobs: Row<JobSummary>[];
		spend: Spend;
		budgetUsd: number;
		budgetTokens: number;
		/** Posts a refresh audit can be queued for. */
		posts: { id: string; title: string; keyword: string }[];
		hasProfile: boolean;
	};
	health: {
		summaries: Health;
		issues: Row<Issue>[];
		tasks: Tasks;
		inspected: { indexed: number; notIndexed: number; pending: number };
		links: { most: LinkedPage[]; orphans: LinkedPage[] };
	};
	settings: {
		values: Omit<Settings, SecretKey>;
		saved: Record<SecretKey, boolean>;
		spend: Spend;
	};
	activity: { tasks: Tasks };
	/** What the top bar needs to know. */
	nav: { backlinks: boolean };
}

export type ViewName = keyof Views;
