/**
 * Every suggestion is a filter over stored data. Rows come with the numbers that put them there, and
 * those with a click estimate are ranked by it. Keyword rows are grouped by the page they concern.
 */
import type { PluginContext } from "emdash";
import { citation, ease, missedClicks, newPage, rankUp, worth } from "../lib/gain";
import { ISSUE_LABELS, isLowCtr, number, pagePath, percent, position } from "../lib/format";
import { mergeKeywords, type KeywordRow } from "../lib/keywords";
import { terms } from "../lib/links";
import { keywordFilter, MIN_COMPETITOR, type KeywordFilter } from "../lib/relevance";
import { RULES, type Action, type Metrics, type Opportunity, type OpportunityList, type Rule } from "../lib/rules";
import { loadSettings } from "../lib/settings";
import { queryAll, store } from "../lib/store";
import type {
	Backlinks,
	Competitor,
	Idea,
	Ideas,
	Issue,
	LinkIdea,
	LinkNode,
	PageSnapshot,
	Prompt,
	QuerySnapshot,
	Settings,
	TrackedPost,
} from "../types";
import { readBacklinks } from "./backlinks";
import { LINK_IDEAS_KEY, LINKS_KEY } from "./health";
import { listCompetitors } from "./insights";
import { IDEAS_KEY, listRecords } from "./keywords";
import { getProfile, readKeywordScores, readScores } from "./profile";
import { readWeights } from "./autopilot";
import { readPrompts } from "./prompts";

const MAX_ROWS = 50;
const STALE_MS = 180 * 86_400_000;
const STALE_CLICKS = 10;
const DROP = -30;

export interface OpportunityData {
	rows: KeywordRow[];
	pages: PageSnapshot[];
	queries: QuerySnapshot[];
	posts: { id: string; data: TrackedPost }[];
	issues: Issue[];
	competitors: Competitor[];
	ideas: Idea[];
	prompts: Prompt[];
	nodes: LinkNode[];
	linkIdeas: LinkIdea[];
	/** Null while backlinks are off. */
	backlinks: Backlinks | null;
	/** Which keywords are worth suggesting. */
	fits: KeywordFilter;
	/** AI competitor scores by domain. */
	competitorScores: Record<string, number>;
	/** AI relevance scores by lowercase keyword. */
	scores: Record<string, number>;
	/** What posts of each intent earned against their estimate. */
	learned: Record<string, number>;
}

const searches = (row: KeywordRow) => row.volume ?? row.impressions ?? 0;
const words = (text: string) => new Set(terms(text).filter((w) => w.length > 2));

const searchNote = (volume: number | null, difficulty: number | null) =>
	[volume !== null && `${number(volume)} searches`, difficulty !== null && `difficulty ${difficulty}`].filter(Boolean).join(" · ");

/** One keyword's part of a row that may cover several keywords of a page. */
interface Part {
	path: string;
	keyword: string;
	/** Used when the keyword is alone in its row. */
	detail: string;
	gain: number | null;
	size: number;
	metrics: Metrics;
	note: string;
}

/** Keywords named in a grouped row. */
const NAMED = 3;

const total = (values: number[]) => values.reduce((sum, value) => sum + value, 0);

export function findOpportunities(data: OpportunityData, today = Date.now()): OpportunityList[] {
	const found = new Map<Rule, Opportunity[]>((Object.keys(RULES) as Rule[]).map((rule) => [rule, []]));
	type Row = Pick<Opportunity, "subject" | "detail" | "size"> & Partial<Pick<Opportunity, "gain" | "path" | "keywords" | "metrics" | "note">>;
	const add = (rule: Rule, row: Row, ...actions: Action[]) => {
		const list = found.get(rule)!;
		list.push({ gain: null, path: "", keywords: [], metrics: {}, note: "", ...row, key: `${rule}:${list.length}:${row.subject}`, rule, actions });
	};
	const weight = (keyword: string, intent?: string | null) => worth(data.scores[keyword.toLowerCase()], intent, data.learned);
	const intents = new Map(data.rows.map((r) => [r.keyword.toLowerCase(), r.intent]));
	const relevance = (keyword: string) => data.scores[keyword.toLowerCase()] ?? null;
	const byKeyword = (keyword: string): Metrics => {
		const row = data.rows.find((r) => r.keyword.toLowerCase() === keyword.toLowerCase());
		return {
			searches: row?.volume,
			impressions: row?.impressions,
			position: row?.position,
			difficulty: row?.difficulty,
			intent: row?.intent,
			relevance: relevance(keyword),
		};
	};
	/** A row with a click estimate, ranked by what those clicks are worth. */
	const estimate = (clicks: number, factor: number) => ({ gain: Math.round(clicks), size: clicks * factor });

	// Keyword-only tracked records have no page.
	const posts = data.posts.filter((p) => p.data.entryId);
	const byPath = new Map(posts.map((p) => [pagePath(p.data.url), p]));
	const urls = new Map(data.pages.map((p) => [p.path, p.url]));
	const ranked = new Set(data.rows.map((r) => r.keyword.toLowerCase()));
	const title = (path: string) => byPath.get(path)?.data.title ?? path;

	/** Refresh our post when the page is one, open the page otherwise, write when there is none. */
	const improve = (path: string, keyword: string): Action => {
		const post = byPath.get(path);
		if (post) return { type: "writer", label: "Refresh", keyword: keyword || post.data.keyword, refresh: post.id };
		if (path) return { type: "url", label: "Open", url: urls.get(path) ?? path };
		return { type: "writer", label: "Write", keyword };
	};

	/** One row per page. Keywords without a known page keep a row each. */
	const addByPage = (rule: Rule, parts: Part[], summary: (count: number) => string, action: (path: string, keywords: string[]) => Action) => {
		const pages = new Map<string, Part[]>();
		for (const part of parts) {
			const key = part.path || `?${part.keyword}`;
			const group = pages.get(key);
			if (group) group.push(part);
			else pages.set(key, [part]);
		}
		for (const group of pages.values()) {
			group.sort((a, b) => b.size - a.size);
			const { path, keyword, detail } = group[0]!;
			const keywords = group.map((p) => p.keyword);
			const gains = group.flatMap((p) => (p.gain === null ? [] : [p.gain]));
			const more = keywords.length > NAMED ? ` and ${keywords.length - NAMED} more` : "";
			// A grouped row adds up the searches, takes the best position and describes its first keyword.
			const sum = (pick: (m: Metrics) => number | null | undefined) => {
				const values = group.flatMap((p) => pick(p.metrics) ?? []);
				return values.length ? total(values) : null;
			};
			const positions = group.flatMap((p) => p.metrics.position ?? []);
			const named = `${keywords.slice(0, NAMED).join(", ")}${more}`;
			add(
				rule,
				{
					metrics: {
						...group[0]!.metrics,
						count: group.length,
						searches: sum((m) => m.searches),
						impressions: sum((m) => m.impressions),
						position: positions.length ? Math.min(...positions) : null,
					},
					note: group.length > 1 ? [named, group[0]!.note].filter(Boolean).join(" · ") : group[0]!.note,
					subject: group.length > 1 ? title(path) : keyword,
					detail: group.length > 1 ? `${summary(group.length)}: ${named}` : detail,
					size: total(group.map((p) => p.size)),
					gain: gains.length ? Math.round(total(gains)) : null,
					path,
					keywords,
				},
				action(path, keywords),
			);
		}
	};
	const striking: Part[] = [];
	for (const row of data.rows) {
		if (row.position < 3.5 || row.position >= 15.5 || searches(row) < 10 || !data.fits(row, true)) continue;
		const metric = row.volume !== null ? searchNote(row.volume, row.difficulty) : `${number(row.impressions ?? 0)} impressions`;
		const gain = rankUp(searches(row), row.position);
		striking.push({
			path: row.path,
			keyword: row.keyword,
			detail: `Position ${position(row.position)} · ${metric}${row.path ? ` · ${row.path}` : ""}`,
			gain,
			size: gain * weight(row.keyword, row.intent) * ease(row.difficulty),
			metrics: byKeyword(row.keyword),
			note: row.path,
		});
	}
	addByPage("low_hanging", striking, (count) => `${count} keywords at positions 4 to 15`, (path, [keyword]) => improve(path, keyword!));

	const uncited: Part[] = [];
	const featured = new Set<string>();
	for (const row of data.rows) {
		if (row.position < 1.5 || row.position >= 8.5 || !data.fits(row, true)) continue;
		const missed = (["ai_overview", "featured_snippet"] as const).filter((f) => row.features.includes(f) && !row.citedIn.includes(f));
		if (!missed.length) continue;
		featured.add(row.keyword.toLowerCase());
		const names = missed.map((f) => (f === "ai_overview" ? "AI Overview" : "featured snippet")).join(" and ");
		const gain = citation(searches(row), row.position);
		uncited.push({
			path: row.path,
			keyword: row.keyword,
			detail: `Position ${position(row.position)}, not cited in the ${names}`,
			gain,
			size: gain * weight(row.keyword, row.intent),
			metrics: byKeyword(row.keyword),
			note: `Not cited in the ${names}`,
		});
	}
	// Daily rank checks see the AI Overview sooner than the monthly keyword refresh.
	for (const { data: post } of data.posts) {
		if (!post.aiOverview?.present || post.aiOverview.cited || !post.position || post.position < 2 || post.position > 8) continue;
		if (featured.has(post.keyword.toLowerCase()) || !data.fits(post, true)) continue;
		uncited.push({
			path: post.url ? pagePath(post.url) : "",
			keyword: post.keyword,
			detail: `Position ${post.position}, not cited in the AI Overview`,
			gain: null,
			size: 0,
			metrics: { position: post.position, relevance: relevance(post.keyword) },
			note: "Not cited in the AI Overview",
		});
	}
	addByPage("serp_feature", uncited, (count) => `${count} keywords not cited in the answer above the results`, (path, [keyword]) => improve(path, keyword!));

	for (const page of data.pages) {
		const old = page.oldClicks ?? 0;
		const longDrop = old >= STALE_CLICKS ? Math.round(((page.clicks - old) / old) * 100) : 0;
		const recent = page.status === "Decaying";
		if (recent || longDrop <= DROP) {
			add(
				"declining",
				{
					subject: title(page.path),
					detail: recent
						? `Clicks ${page.change}% in 28 days (${number(page.prevClicks)} → ${number(page.clicks)})`
						: `Clicks ${longDrop}% in six months (${number(old)} → ${number(page.clicks)})`,
					...estimate(Math.max(page.prevClicks, old, page.clicks) - page.clicks, weight(page.topQuery, intents.get(page.topQuery.toLowerCase()))),
					path: page.path,
					metrics: {
						clicks: page.clicks,
						change: recent ? page.change : longDrop,
						position: page.position,
					},
					note: recent ? `Was ${number(page.prevClicks)} clicks, 28 days earlier` : `Was ${number(old)} clicks, six months ago`,
				},
				improve(page.path, page.topQuery),
			);
		} else if (isLowCtr(page)) {
			const post = byPath.get(page.path);
			add(
				"low_ctr",
				{
					subject: title(page.path),
					detail: `Click rate ${percent(page.ctr)} at position ${position(page.position)}, ${number(page.impressions)} impressions`,
					...estimate(missedClicks(page.impressions, page.position, page.ctr), weight(page.topQuery, intents.get(page.topQuery.toLowerCase()))),
					path: page.path,
					metrics: { impressions: page.impressions, clicks: page.clicks, ctr: page.ctr, position: page.position },
					note: page.topQuery,
				},
				post
					? { type: "entry", label: "Rewrite title", collection: post.data.collection, entryId: post.data.entryId }
					: { type: "url", label: "Open", url: page.url },
			);
		}
	}

	const ideas = data.ideas.filter((idea) => !ranked.has(idea.keyword.toLowerCase()) && data.fits(idea, false));
	for (const idea of ideas) {
		add(
			"easy_win",
			{
				subject: idea.keyword,
				detail: `${searchNote(idea.volume, idea.difficulty)}${idea.pillar ? ` · ${idea.pillar}` : ""}`,
				...estimate(newPage(idea.volume ?? 0), weight(idea.keyword, idea.intent) * ease(idea.difficulty)),
				keywords: [idea.keyword],
				metrics: { searches: idea.volume, difficulty: idea.difficulty, intent: idea.intent, relevance: relevance(idea.keyword) },
				note: idea.pillar,
			},
			{ type: "writer", label: "Write", keyword: idea.keyword },
		);
	}

	const gaps = new Set<string>();
	for (const competitor of data.competitors) {
		if ((data.competitorScores[competitor.domain] ?? 100) < MIN_COMPETITOR) continue;
		const wanted = competitor.gap.filter((k) => data.fits(k, false));
		for (const keyword of wanted) {
			const key = keyword.keyword.toLowerCase();
			if (gaps.has(key) || ranked.has(key)) continue;
			gaps.add(key);
			const own = words(keyword.keyword);
			const cluster = wanted
				.filter((k) => k !== keyword && [...words(k.keyword)].some((w) => own.has(w)))
				.map((k) => k.keyword)
				.slice(0, 11);
			add(
				"gap",
				{
					subject: keyword.keyword,
					detail: `${competitor.domain} ranks · ${searchNote(keyword.volume, keyword.difficulty)}`,
					...estimate(newPage(keyword.volume ?? 0), weight(keyword.keyword, keyword.intent) * ease(keyword.difficulty)),
					keywords: [keyword.keyword],
					metrics: { searches: keyword.volume, difficulty: keyword.difficulty, intent: keyword.intent, relevance: relevance(keyword.keyword) },
					note: `${competitor.domain} ranks`,
				},
				{ type: "writer", label: "Write", keyword: keyword.keyword, cluster },
			);
		}
	}

	for (const prompt of data.prompts) {
		const missed = (["google", "chatgpt"] as const).filter((e) => prompt[e]?.answered && !prompt[e]!.cited);
		if (!missed.length) continue;
		const instead = [...new Set(missed.flatMap((e) => prompt[e]!.domains))].slice(0, 3);
		const asked = words(prompt.text);
		// The post sharing most words with the question, if it shares at least two.
		const closest = posts
			.map((p) => ({ p, shared: [...words(p.data.keyword)].filter((w) => asked.has(w)).length }))
			.filter((c) => c.shared >= 2)
			.sort((a, b) => b.shared - a.shared)[0]?.p;
		const engines = missed.map((e) => (e === "google" ? "Google" : "ChatGPT")).join(" and ");
		add(
			"ai_uncited",
			{
				subject: prompt.text,
				detail: `${engines} answers without us${instead.length ? `, citing ${instead.join(", ")}` : ""}`,
				size: missed.length,
				note: `${engines} answers without us${instead.length ? `, citing ${instead.join(", ")}` : ""}`,
			},
			closest
				? { type: "writer", label: "Refresh", keyword: closest.data.keyword, refresh: closest.id }
				: { type: "writer", label: "Write", keyword: prompt.text },
		);
	}

	// Without Search Console every old post would look unread.
	if (data.pages.length) {
		const clicks = new Map(data.pages.map((p) => [p.path, p.clicks]));
		for (const node of data.nodes) {
			const updated = Date.parse(node.updatedAt ?? "");
			if (!updated || today - updated < STALE_MS || (clicks.get(node.path) ?? 0) >= STALE_CLICKS) continue;
			const post = byPath.get(node.path);
			add(
				"stale",
				{
					subject: node.title,
					detail: `Last updated ${node.updatedAt!.slice(0, 10)}, ${number(clicks.get(node.path) ?? 0)} clicks in 28 days`,
					size: today - updated,
					path: node.path,
					metrics: { clicks: clicks.get(node.path) ?? 0, updated: node.updatedAt!.slice(0, 10) },
				},
				post?.data.keyword
					? { type: "writer", label: "Refresh", keyword: post.data.keyword, refresh: post.id }
					: { type: "entry", label: "Edit", collection: node.collection, entryId: node.id },
			);
		}
	}

	const split: Part[] = [];
	for (const query of data.queries) {
		if (!query.competing.length || !data.fits({ keyword: query.query }, true)) continue;
		const gain = missedClicks(query.impressions, query.position, query.ctr);
		split.push({
			path: query.bestPath,
			keyword: query.query,
			detail: `Split between ${[query.bestPath, ...query.competing].join(", ")}`,
			gain,
			size: gain * weight(query.query, intents.get(query.query.toLowerCase())),
			metrics: { ...byKeyword(query.query), impressions: query.impressions, position: query.position, ctr: query.ctr },
			note: `Split between ${[query.bestPath, ...query.competing].join(", ")}`,
		});
	}
	addByPage(
		"cannibalization",
		split,
		(count) => `${count} queries split with other pages`,
		() => ({ type: "page", label: "Review", page: "performance#queries" }),
	);

	const nodes = new Map(data.nodes.map((n) => [n.path, n]));
	for (const [i, idea] of data.linkIdeas.entries()) {
		const from = nodes.get(idea.from);
		const to = nodes.get(idea.to);
		if (!from || !to) continue;
		add(
			"internal_link",
			{ subject: from.title, detail: `Mentions "${idea.query}" without linking to ${idea.to}`, size: data.linkIdeas.length - i, path: idea.from, note: `Mentions "${idea.query}" without linking to ${idea.to}` },
			{ type: "entry", label: "Edit", collection: from.collection, entryId: from.id },
			{ type: "url", label: "Target", url: urls.get(idea.to) ?? idea.to },
		);
	}

	for (const issue of data.issues) {
		const rule = issue.type === "generic_anchor" ? "generic_anchor" : issue.severity === "error" ? "critical" : null;
		if (!rule) continue;
		const label = rule === "critical" ? "Fix" : "Edit";
		add(
			rule,
			{
				subject: issue.title,
				detail: rule === "critical" ? `${ISSUE_LABELS[issue.type] ?? issue.type}${issue.detail ? `: ${issue.detail}` : ""}` : issue.detail,
				size: 0,
				note: rule === "critical" ? `${ISSUE_LABELS[issue.type] ?? issue.type}${issue.detail ? `: ${issue.detail}` : ""}` : issue.detail,
			},
			issue.collection && issue.entryId
				? { type: "entry", label, collection: issue.collection, entryId: issue.entryId }
				: { type: "url", label: "Open", url: issue.url },
		);
	}

	for (const { id, data: post } of posts) {
		if (!post.index || post.index.indexed) continue;
		add("not_indexed", { subject: post.title, detail: post.index.coverage, note: post.index.coverage, size: 0, path: pagePath(post.url) }, { type: "run", label: "Inspect", id: "inspect", value: id });
	}

	for (const domain of data.backlinks?.intersect ?? []) {
		add(
			"link_intersect",
			{ subject: domain.domain, detail: `Links to ${domain.competitors.join(", ")}`, size: domain.competitors.length * 10_000 + domain.rank, note: `Links to ${domain.competitors.join(", ")}` },
			{ type: "url", label: "Open", url: `https://${domain.domain}` },
		);
	}
	for (const link of data.backlinks?.broken ?? []) {
		add(
			"broken_backlink",
			{ subject: pagePath(link.to) || link.to, detail: `Linked from ${link.from}${link.status ? ` · status ${link.status}` : ""}`, note: `Linked from ${link.from}${link.status ? ` · status ${link.status}` : ""}`, size: 0 },
			{ type: "url", label: "Check target", url: link.to },
			{ type: "url", label: "Source", url: link.from },
		);
	}

	return [...found]
		.filter(([rule]) => !RULES[rule].backlinks || data.backlinks)
		.map(([rule, items]) => ({ rule, total: items.length, items: items.sort((a, b) => b.size - a.size).slice(0, MAX_ROWS) }));
}

export async function loadOpportunityData(ctx: PluginContext, settings?: Settings): Promise<OpportunityData> {
	const s = settings ?? (await loadSettings(ctx));
	const db = store(ctx);
	const [pages, queries, posts, issues, competitors, records, ideas, prompts, nodes, linkIdeas, backlinks, profile, scores, competitorScores, learned] = await Promise.all([
		queryAll(db.pages, {}, 2000),
		queryAll(db.queries, {}, 1000),
		queryAll(db.tracked, {}, 20000),
		queryAll(db.issues, {}, 900),
		listCompetitors(ctx),
		listRecords(ctx, s),
		ctx.kv.get<Ideas>(IDEAS_KEY),
		readPrompts(ctx),
		ctx.kv.get<LinkNode[]>(LINKS_KEY),
		ctx.kv.get<LinkIdea[]>(LINK_IDEAS_KEY),
		s.backlinks ? readBacklinks(ctx, s) : null,
		getProfile(ctx),
		readKeywordScores(ctx),
		readScores(ctx),
		readWeights(ctx),
	]);
	const snapshots = queries.map((r) => r.data);
	const competitorDomains = [...competitors.map((c) => c.domain), ...(profile?.competitors ?? [])];
	return {
		fits: keywordFilter({ scores, brandTerms: s.brandTerms, competitorDomains, profile, canScore: Boolean(s.llmApiKey && profile) }),
		competitorScores,
		scores,
		learned,
		rows: mergeKeywords(snapshots, records, s.brandTerms),
		pages: pages.map((r) => r.data),
		queries: snapshots,
		posts,
		issues: issues.map((r) => r.data),
		competitors,
		ideas: ideas?.items ?? [],
		prompts: prompts.items,
		nodes: nodes ?? [],
		linkIdeas: linkIdeas ?? [],
		// An empty record still shows the backlink rules before the first refresh.
		backlinks: s.backlinks ? (backlinks ?? { domain: s.targetDomain, updatedAt: "", summary: null, domains: [], links: [], broken: [], anchors: [], monthly: [], intersect: [], unavailable: {} }) : null,
	};
}
