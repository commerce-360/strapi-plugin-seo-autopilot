/** Data behind the Overview, Keywords, Pages, Content and Comments pages. Reads storage only. */
import type { PluginContext } from "emdash";
import { intentTotals } from "./lib/keywords";
import { pagePath } from "./lib/format";
import { RULES, type Opportunity } from "./lib/rules";
import { loadSettings } from "./lib/settings";
import { queryAll, store } from "./lib/store";
import { hasTregToken } from "./services/treg";
import { gscEnabled } from "./services/google";
import { CONTENT_KEY } from "./services/health";
import { readHistory } from "./services/history";
import { FLAGS_KEY, REFRESHED_KEY, brandTerms, mentionId } from "./services/mentions";
import { findOpportunities, loadOpportunityData } from "./services/opportunities";
import { readSetup } from "./services/setup";
import { DAILY_KEY, GSC_KEY } from "./services/sync";
import type { ContentInfo, DailyTotal, Mention, MentionFlags } from "./types";
import type { ContentRow, Insight, MentionRow, PageRow, QueryRow, Views } from "./views";

async function mentionRows(ctx: PluginContext): Promise<MentionRow[]> {
	const [rows, flags] = await Promise.all([
		queryAll(store(ctx).mentions, { orderBy: { publishedAt: "desc" } }, 500),
		ctx.kv.get<Record<string, MentionFlags>>(FLAGS_KEY),
	]);
	return rows.map(({ id, data }) => ({ ...data, id, flags: flags?.[id] ?? {} }));
}

const aiState = (row: { features: string[]; citedIn: string[] }): QueryRow["ai"] =>
	row.citedIn.includes("ai_overview") ? "cited" : row.features.includes("ai_overview") ? "shown" : row.features.length ? "none" : null;

export async function home(ctx: PluginContext): Promise<Views["home"]> {
	const s = await loadSettings(ctx);
	const [data, daily, synced, months, setup, mentions, content] = await Promise.all([
		loadOpportunityData(ctx, s),
		ctx.kv.get<DailyTotal[]>(DAILY_KEY),
		ctx.kv.get<{ at: string }>(GSC_KEY),
		readHistory(ctx, { gsc: s.gscSiteUrl, dfs: s.targetDomain }),
		readSetup(ctx),
		mentionRows(ctx),
		ctx.kv.get<ContentInfo[]>(CONTENT_KEY),
	]);
	const known = data.rows.filter((r) => r.features.length);
	const shown = known.filter((r) => r.features.includes("ai_overview"));
	const cited = shown.filter((r) => r.citedIn.includes("ai_overview"));
	const topQueries = [...data.rows]
		.sort((a, b) => (b.clicks ?? b.traffic ?? 0) - (a.clicks ?? a.traffic ?? 0))
		.slice(0, 5)
		.map((r) => ({ ...r, ai: aiState(r) }));

	const lists = findOpportunities(data);
	const count = (rule: keyof typeof RULES) => lists.find((l) => l.rule === rule)?.total ?? 0;
	const striking = data.rows.filter((r) => r.position >= 4 && r.position <= 20 && (r.impressions ?? 0) >= 100).length;
	const insights: Insight[] = [];
	if (shown.length) {
		insights.push({
			tone: cited.length ? "success" : "warning",
			title: `Cited in ${cited.length} of ${shown.length} AI Overviews`,
			text: "Counted over keywords whose results page shows an AI Overview (Treg).",
			page: "visibility",
			link: "See AI answers",
		});
	}
	if (striking) {
		insights.push({ tone: "info", title: `${striking} keywords sit at positions 4 to 20`, text: "A better page or answer can move them onto the first page.", page: "opportunities", link: "See opportunities" });
	}
	if (count("declining")) {
		insights.push({ tone: "warning", title: `${count("declining")} pages lose clicks`, text: "Clicks fell 30% or more against the last 28 days or six months ago.", page: "opportunities", link: "Review pages" });
	}
	if (content?.length) {
		const noFaq = content.filter((c) => c.aeo.some((a) => a.id === "faq" && !a.ok)).length;
		if (noFaq) insights.push({ tone: "info", title: `${noFaq} of ${content.length} pages have no FAQ section`, text: "A short FAQ with direct answers makes a page easier to cite in AI answers.", page: "content", link: "Open content" });
	}
	const negative = mentions.filter((m) => m.sentiment === "negative" && !m.flags.ignored && !m.flags.read).length;
	if (negative) insights.push({ tone: "warning", title: `${negative} unread negative mentions`, text: "People are writing critically about the brand.", page: "comments", link: "Read them" });

	const visible = mentions.filter((m) => !m.flags.ignored);
	return {
		setupFinished: Boolean(setup.finishedAt || setup.exitedAt),
		gsc: gscEnabled(s) || Boolean(s.reportDate),
		syncedAt: synced?.at ?? "",
		targetDomain: s.targetDomain,
		daily: daily ?? [],
		history: months,
		ai: { known: known.length, shown: shown.length, cited: cited.length },
		topQueries,
		queryOpportunities: lists.map((list) => ({ ...list, items: list.items.slice(0, 5) })),
		insights: insights.slice(0, 4),
		mentions: {
			configured: hasTregToken(s),
			total: visible.length,
			positive: visible.filter((m) => m.sentiment === "positive").length,
			neutral: visible.filter((m) => m.sentiment === "neutral").length,
			negative: visible.filter((m) => m.sentiment === "negative").length,
			recent: visible.slice(0, 4),
			dates: visible.map((m) => m.publishedAt.slice(0, 10)),
		},
	};
}

export async function rankings(ctx: PluginContext): Promise<Views["rankings"]> {
	const s = await loadSettings(ctx);
	const [data, daily, synced, months] = await Promise.all([
		loadOpportunityData(ctx, s),
		ctx.kv.get<DailyTotal[]>(DAILY_KEY),
		ctx.kv.get<{ at: string }>(GSC_KEY),
		readHistory(ctx, { gsc: s.gscSiteUrl, dfs: s.targetDomain }),
	]);
	const refreshed = await ctx.kv.get<{ at: string; domain: string }>("keywords:refreshed");
	const rows = [...data.rows].sort((a, b) => (b.clicks ?? b.traffic ?? 0) - (a.clicks ?? a.traffic ?? 0)).slice(0, 1_000);
	return {
		gsc: gscEnabled(s) || Boolean(s.reportDate),
		syncedAt: synced?.at ?? "",
		refreshedAt: refreshed?.domain === s.targetDomain ? refreshed.at : "",
		intents: intentTotals(data.rows),
		rows,
		daily: daily ?? [],
		history: months,
		tracked: data.posts.filter((p) => p.data.tracking && p.data.keyword).map((p) => ({ keyword: p.data.keyword, position: p.data.position, history: p.data.history })),
		competing: Object.fromEntries(data.queries.filter((q) => q.competing.length).map((q) => [q.query.toLowerCase(), [q.bestPath, ...q.competing]])),
		locationCode: s.locationCode,
		languageCode: s.languageCode,
		hasDfs: hasTregToken(s),
	};
}

export async function sitePages(ctx: PluginContext): Promise<Views["sitePages"]> {
	const s = await loadSettings(ctx);
	const [data, daily, synced, content] = await Promise.all([
		loadOpportunityData(ctx, s),
		ctx.kv.get<DailyTotal[]>(DAILY_KEY),
		ctx.kv.get<{ at: string }>(GSC_KEY),
		ctx.kv.get<ContentInfo[]>(CONTENT_KEY),
	]);
	const info = new Map((content ?? []).map((c) => [c.path, c]));
	const index = new Map(data.posts.filter((p) => p.data.url).map((p) => [pagePath(p.data.url), p.data.index]));
	const keywords = new Map<string, { count: number; ai: number }>();
	for (const row of data.rows) {
		const entry = keywords.get(row.path) ?? { count: 0, ai: 0 };
		entry.count++;
		if (row.citedIn.includes("ai_overview")) entry.ai++;
		keywords.set(row.path, entry);
	}
	const issues = new Map<string, PageRow["issues"]>();
	for (const issue of data.issues) {
		const list = issues.get(issue.url) ?? [];
		list.push({ type: issue.type, title: issue.title, detail: issue.detail, severity: issue.severity, level: issue.level });
		issues.set(issue.url, list);
	}
	const advice = new Map<string, PageRow["recommendations"]>();
	for (const list of findOpportunities(data)) {
		for (const item of list.items) {
			if (!item.path) continue;
			advice.set(item.path, [...(advice.get(item.path) ?? []), { title: RULES[list.rule].title, detail: item.detail }]);
		}
	}
	const observed = new Map(data.pages.map(p => [p.path,p]));
	const entries = new Map(data.posts.filter(p=>p.data.entryId).map(p=>[pagePath(p.data.url),p.data]));
	const paths = new Set([...observed.keys(),...info.keys(),...entries.keys()]);
	const pages: PageRow[] = [...paths].map((path) => {
		const post = entries.get(path);
		const measured = observed.get(path);
		const p = measured ?? {path, url:post?.url || ctx.url(path),clicks:0,impressions:0,ctr:0,position:0,prevClicks:0,change:null,status:"Stable" as const,topQuery:"",queries:[]};
		const known = info.get(p.path);
		const kw = keywords.get(p.path);
		return {
			path: p.path,
			url: p.url,
			title: known?.title || post?.title || p.path,
			measured: Boolean(measured),
			type: known?.collection ?? post?.collection ?? "page",
			entry: post ? {collection:post.collection,id:post.entryId} : undefined,
			clicks: p.clicks,
			impressions: p.impressions,
			ctr: p.ctr,
			position: p.position,
			prevClicks: p.prevClicks,
			change: p.change,
			status: p.status,
			topQuery: p.topQuery,
			queries: p.queries,
			keywords: kw?.count ?? p.queries.length,
			aiCitations: kw?.ai ?? 0,
			issues: issues.get(p.path) ?? [],
			index: index.get(p.path),
			recommendations: advice.get(p.path) ?? [],
			...(known
				? {
						entry: { collection: known.collection, id: known.id },
						seoTitle: known.seoTitle,
						description: known.description,
						words: known.words,
						headings: known.headings,
						internalLinks: known.internalLinks,
					}
				: {}),
		};
	});
	const states = pages.map(page => page.index);
	return {
		gsc: gscEnabled(s) || Boolean(s.reportDate),
		syncedAt: synced?.at ?? "",
		daily: daily ?? [],
		pages,
		audited: content?.length ?? 0,
		indexed: {
			yes: states.filter((i) => i?.indexed).length,
			no: states.filter((i) => i && !i.indexed).length,
			pending: states.filter((i) => !i).length,
		},
	};
}

/** 100 minus 20 per error and 8 per warning the on-page audit found for the page. */
export const seoScore = (issues: PageRow["issues"]) =>
	Math.max(0, 100 - issues.filter((i) => i.level === "onpage").reduce((sum, i) => sum + (i.severity === "error" ? 20 : 8), 0));

export async function contentView(ctx: PluginContext): Promise<Views["content"]> {
	const s = await loadSettings(ctx);
	const [data, content, audit, guidelines] = await Promise.all([
		loadOpportunityData(ctx, s),
		ctx.kv.get<ContentInfo[]>(CONTENT_KEY),
		ctx.kv.get<{ updatedAt: string }>("health:onpage"),
		store(ctx).guidelines.query({ orderBy: { createdAt: "desc" }, limit: 30 }),
	]);
	const pages = new Map(data.pages.map((p) => [p.path, p]));
	const posts = new Map(data.posts.map((p) => [`${p.data.collection}:${p.data.entryId}`, p.data]));
	const issues = new Map<string, PageRow["issues"]>();
	for (const issue of data.issues) {
		const list = issues.get(issue.url) ?? [];
		list.push({ type: issue.type, title: issue.title, detail: issue.detail, severity: issue.severity, level: issue.level });
		issues.set(issue.url, list);
	}
	const items: ContentRow[] = (content ?? []).map((c) => {
		const own = issues.get(c.path) ?? [];
		const post = posts.get(`${c.collection}:${c.id}`);
		return {
			...c,
			issues: own,
			seoScore: audit ? seoScore(own) : null,
			clicks: pages.get(c.path)?.clicks ?? null,
			position: pages.get(c.path)?.position ?? null,
			keyword: post?.keyword ?? pages.get(c.path)?.topQuery ?? "",
			postKey: `${c.collection}:${c.id}`,
		};
	});
	const lists = findOpportunities(data);
	const opportunities: Opportunity[] = lists
		.filter((l) => RULES[l.rule].group === "content" && ["easy_win", "gap", "low_hanging", "ai_uncited", "serp_feature"].includes(l.rule))
		.flatMap((l) => l.items)
		.sort((a, b) => (b.gain ?? 0) - (a.gain ?? 0) || b.size - a.size)
		.slice(0, 12);
	const updates = new Set(lists.filter((l) => ["declining", "stale", "low_ctr"].includes(l.rule)).flatMap((l) => l.items.map((i) => i.path)).filter(Boolean)).size;
	return { auditedAt: audit?.updatedAt ?? "", items, opportunities, updates, guidelines: guidelines.items };
}

export async function comments(ctx: PluginContext): Promise<Views["comments"]> {
	const s = await loadSettings(ctx);
	const [mentions, refreshed, terms] = await Promise.all([
		mentionRows(ctx),
		ctx.kv.get<{ at: string }>(REFRESHED_KEY),
		brandTerms(ctx),
	]);
	return { hasDfs: hasTregToken(s), hasLlm: Boolean(s.llmApiKey), terms, refreshedAt: refreshed?.at ?? "", mentions };
}

export { mentionId, type Mention };
