/** The opportunity rules: what each one finds, on which data, and the action a row offers. Pure. */

export type Rule =
	| "low_hanging"
	| "easy_win"
	| "serp_feature"
	| "gap"
	| "ai_uncited"
	| "declining"
	| "stale"
	| "cannibalization"
	| "low_ctr"
	| "internal_link"
	| "generic_anchor"
	| "link_intersect"
	| "broken_backlink"
	| "critical"
	| "not_indexed";

export type Group = "content" | "links" | "technical";
export type Tab = "quick" | "gaps" | "issues";

export const GROUPS: Record<Group, string> = { content: "Content", links: "Links", technical: "Technical" };
export const TABS: Record<Tab, string> = { quick: "Quick wins", gaps: "Gaps", issues: "Site issues" };

export interface RuleInfo {
	group: Group;
	tab: Tab;
	title: string;
	text: string;
	source: string;
	/** Only shown with backlinks on. */
	backlinks?: boolean;
}

/** In the order rows are offered when lists are mixed. */
/** What every keyword rule leaves out. */
export const KEYWORD_FILTER_TEXT =
	"Keyword suggestions leave out our own brand, searches for another site (comparisons such as \"alternative\" or \"vs\" stay) and keywords scored under 50 for relevance. Content gap skips competitors scored under 60.";

export const ESTIMATE_TEXT =
	"Estimated clicks are extra clicks a month, from typical click rates by position: reaching position 3 on a page we improve, position 5 with a new page. Rows are ordered by those clicks weighted by relevance, intent and, where it applies, difficulty.";

export const RULES: Record<Rule, RuleInfo> = {
	low_hanging: { group: "content", tab: "quick", title: "Low-hanging fruit", text: "We rank 4 to 15. One row per page.", source: "GSC + Treg" },
	serp_feature: { group: "content", tab: "quick", title: "AI Overviews and snippets", text: "We rank 2 to 8 and the AI Overview or featured snippet does not cite us.", source: "Treg" },
	low_ctr: { group: "content", tab: "quick", title: "Low click rate", text: "First page, but the click rate is under half the usual rate for the position.", source: "GSC" },
	declining: { group: "content", tab: "quick", title: "Declining traffic", text: "Clicks down 30% or more against the last 28 days or six months ago.", source: "GSC" },
	easy_win: { group: "content", tab: "gaps", title: "Easy wins", text: "Difficulty under 30, 50 or more searches, near our topics, and no page of ours ranks.", source: "Treg + AI" },
	gap: { group: "content", tab: "gaps", title: "Content gap", text: "A competitor ranks and we do not.", source: "Treg" },
	ai_uncited: { group: "content", tab: "gaps", title: "Missing from AI answers", text: "A buyer question gets an AI answer that does not cite us.", source: "Treg" },
	stale: { group: "content", tab: "issues", title: "Stale pages", text: "Not updated for six months and under 10 clicks in 28 days.", source: "Content + GSC" },
	cannibalization: { group: "content", tab: "issues", title: "Cannibalization", text: "One query is split across two or more of our pages.", source: "GSC" },
	internal_link: { group: "links", tab: "quick", title: "Internal link opportunities", text: "A page mentions another page's top query and does not link to it.", source: "Content + GSC" },
	generic_anchor: { group: "links", tab: "issues", title: "Generic link text", text: "Internal links with text such as \"click here\" or \"read more\".", source: "Content" },
	link_intersect: { group: "links", tab: "gaps", title: "Link intersect", text: "Domains that link to two or more competitors and not to us.", source: "Treg", backlinks: true },
	broken_backlink: { group: "links", tab: "issues", title: "Broken backlinks", text: "Links from other sites to a page of ours that fails.", source: "Treg", backlinks: true },
	critical: { group: "technical", tab: "issues", title: "Critical issues", text: "Errors found by the audit.", source: "Audit" },
	not_indexed: { group: "technical", tab: "issues", title: "Not indexed", text: "Published posts Google has not indexed.", source: "GSC" },
};

export type Action = { label: string } & (
	| { type: "writer"; keyword: string; cluster?: string[]; refresh?: string }
	| { type: "run"; id: string; value: string }
	| { type: "entry"; collection: string; entryId: string }
	| { type: "page"; page: string }
	| { type: "url"; url: string }
);

/** The numbers behind a row, shown as table columns. A row only has those its rule knows. */
export interface Metrics {
	/** Keywords the row covers, when it groups several. */
	count?: number;
	/** Treg monthly searches. */
	searches?: number | null;
	/** Search Console, last 28 days. */
	impressions?: number | null;
	clicks?: number | null;
	/** Ratio, 0 to 1. */
	ctr?: number | null;
	position?: number | null;
	difficulty?: number | null;
	/** AI relevance, 0 to 100. */
	relevance?: number | null;
	intent?: string | null;
	/** Change in clicks, percent. */
	change?: number | null;
	/** `YYYY-MM-DD` */
	updated?: string | null;
}

export interface Opportunity {
	key: string;
	rule: Rule;
	subject: string;
	detail: string;
	/** Ranks rows within a rule, and across rules when there is a click estimate. */
	size: number;
	/** Estimated extra clicks a month. Null when the rule has no estimate. */
	gain: number | null;
	/** Our page the row is about, empty when there is none. */
	path: string;
	/** The keywords the row covers. */
	keywords: string[];
	metrics: Metrics;
	/** What the table says beyond the numbers. */
	note: string;
	actions: Action[];
}

export interface OpportunityList {
	rule: Rule;
	total: number;
	items: Opportunity[];
}

/** Rows of a top list kept for rules without an estimate, so errors and AI answers still show. */
const UNESTIMATED = 2;

/**
 * The best rows of one tab: those with the most valuable click estimate first, then rows without one,
 * taken from each rule in turn. A page appears once.
 */
export function topOpportunities(lists: OpportunityList[], tab: Tab | null, count = 5): Opportunity[] {
	const queues = (Object.keys(RULES) as Rule[])
		.filter((rule) => !tab || RULES[rule].tab === tab)
		.map((rule) => lists.find((l) => l.rule === rule)?.items ?? [])
		.filter((items) => items.length);
	const estimated = queues
		.flat()
		.filter((row) => row.gain)
		.sort((a, b) => b.size - a.size);
	const others = queues.map((queue) => queue.filter((row) => !row.gain)).filter((queue) => queue.length);
	const rest: Opportunity[] = [];
	for (let i = 0; others.some((q) => q[i]); i++) {
		for (const queue of others) if (queue[i]) rest.push(queue[i]!);
	}
	const picked: Opportunity[] = [];
	const pages = new Set<string>();
	const take = (rows: Opportunity[], limit: number) => {
		for (const row of rows) {
			if (picked.length >= limit) return;
			if (picked.includes(row) || (row.path && pages.has(row.path))) continue;
			if (row.path) pages.add(row.path);
			picked.push(row);
		}
	};
	take(estimated, count - Math.min(UNESTIMATED, rest.length));
	take(rest, count);
	// Room left when the rows without an estimate were on pages already listed.
	take(estimated, count);
	return picked;
}
