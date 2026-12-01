/** Data each admin page receives from the `view` route. */
import type { NextAction } from "./services/actions";
import type { Topic } from "./services/research";
import type { TaskStatus } from "./services/scheduler";
import type { TaskName } from "./services/schedules";
import type {
	AiVisibility,
	Competitor,
	DailyTotal,
	Guideline,
	HealthLevel,
	HealthSummary,
	Issue,
	Job,
	Overview,
	PageSnapshot,
	QuerySnapshot,
	Research,
	Settings,
	Spend,
	TrackedPost,
	PageViews,
} from "./types";

export type Row<T> = { id: string; data: T };

export type JobSummary = Omit<Job, "serp" | "pages" | "blocks" | "cluster">;

export type SecretKey = "dataforseoLogin" | "dataforseoPassword" | "tregToken" | "llmApiKey" | "gscServiceAccount" | "pagespeedKey" | "mailflareKey";

export type Health = Record<HealthLevel, HealthSummary | null>;

export type Tasks = Partial<Record<TaskName, TaskStatus>>;

export interface Views {
	overview: {
		gsc: boolean;
		ga4: boolean;
		views: PageViews["daily"] | null;
		daily: DailyTotal[];
		/** Pages with search data by average position band. */
		distribution: [string, number][];
		actions: NextAction[];
		health: Health;
		domain: Overview | null;
		competitors: Competitor[];
		/** Tracked keywords whose AI Overview cites us, out of those checked. */
		ai: { cited: number; shown: number; checked: number };
	};
	/** Null when GA4 is not set up. */
	live: { users: number | null };
	performance: {
		gsc: boolean;
		ga4: boolean;
		syncedAt: string;
		pages: PageSnapshot[];
		queries: QuerySnapshot[];
		posts: Row<TrackedPost>[];
		guidelines: Row<Guideline>[];
		tasks: Tasks;
	};
	research: {
		research: Row<Research> | null;
		topics: Topic[];
		competitors: Competitor[];
		domain: Overview | null;
		suggested: { domain: string; shared: number }[];
		visibility: AiVisibility | null;
		targetDomain: string;
		locationCode: number;
		languageCode: string;
	};
	writer: { jobs: Row<JobSummary>[]; spend: Spend; budgetUsd: number; budgetTokens: number };
	health: { summaries: Health; issues: Row<Issue>[]; tasks: Tasks; inspected: { indexed: number; notIndexed: number; pending: number } };
	settings: {
		values: Omit<Settings, SecretKey>;
		saved: Record<SecretKey, boolean>;
		spend: Spend;
	};
	activity: { tasks: Tasks };
}

export type ViewName = keyof Views;
