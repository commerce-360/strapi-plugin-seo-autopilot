import {providerFeed, type ProviderReport} from "../lib/worker";
/**
 * The site audit in three levels: on-page checks (local content), crawl (Treg OnPage)
 * and speed (CrUX field data, PageSpeed as fallback). Plus URL Inspection per post.
 */
import type { PluginContext } from "emdash";
import { bodyToText } from "../lib/blocks";
import { BODY_FIELDS, entryTitle, listPublished, SUMMARY_FIELDS, type PublishedEntry } from "../lib/content";
import { pagePath } from "../lib/format";
import { errorMessage, RateLimitError } from "../lib/http";
import { bodyAnchors, bodyLinks, firstParagraph, imagesWithoutAlt, internalPath, isGenericAnchor, linkIdeas, mentions, orphans } from "../lib/links";
import { loadSettings } from "../lib/settings";
import { hashId, now, queryAll, replaceRows, store } from "../lib/store";
import type { ContentInfo, HealthLevel, HealthSummary, Issue, LinkNode, Settings } from "../types";
import { aeoChecks, headingsOf } from "./aeo";
import { checkPublished } from "./site-check";
import { recordCrawl } from "./audit-history";
import { crawlReport, hasTregToken, startCrawl, type CrawlLink, type CrawlPage } from "./treg";
import { cruxVitals, daysAgo, googleToken, gscEnabled, inspectUrl, labVitals, type Vitals } from "./google";
import { syncWorkerInspections } from "./sync";
import { registerEntries } from "./register";

export const healthKey = (level: HealthLevel) => `health:${level}`;
export const LINKS_KEY = "health:links";
export const CONTENT_KEY = "health:content";
export const LINK_IDEAS_KEY = "health:link-ideas";
const CRAWL_STATE = "health:crawl-task";
const SPEED_STATE = "health:speed-pages";

const MAX_ISSUES = 300;
const MAX_SLUG = 75;
const CRAWL_PAGES = 500;
const SPEED_PAGES = 20;
const WEEK = 7 * 86_400_000;
export const INSPECT_PER_DAY = 50;

type Found = Omit<Issue, "firstSeen" | "level">;

const issueId = (level: HealthLevel, issue: Found) => `${level}-${hashId(`${issue.type}|${issue.url}|${issue.detail}`)}`;

/** Replace one level's issues, keeping the date each was first seen. */
async function saveIssues(ctx: PluginContext, level: HealthLevel, found: Found[], onlyUrl?: string): Promise<void> {
	const { issues } = store(ctx);
	const all = await queryAll(issues, { where: { level } }, 1_000);
	const old = onlyUrl ? all.filter((row) => row.data.url === onlyUrl) : all;
	const seen = new Map(old.map((row) => [row.id, row.data.firstSeen]));
	const rows = new Map(
		found
			.sort((a, b) => Number(b.severity === "error") - Number(a.severity === "error"))
			.slice(0, MAX_ISSUES)
			.map((issue) => {
				const id = issueId(level, issue);
				return [id, { id, data: { ...issue, level, firstSeen: seen.get(id) ?? now() } }];
			}),
	);
	await replaceRows(issues, old.map((r) => r.id), [...rows.values()]);
}

const countByType = (found: Found[]) =>
	found.reduce<Record<string, number>>((counts, issue) => {
		counts[issue.type] = (counts[issue.type] ?? 0) + 1;
		return counts;
	}, {});

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

export interface Inspected {
	item: PublishedEntry;
	keyword: string;
}

/** All on-page checks over the published entries. Pure, apart from reading the entries. */
export function onPageChecks(pages: Inspected[], domain: string, sitemap: Set<string> | null) {
	const bodies = pages.map(({ item }) => {
		const field =
			BODY_FIELDS.find((f) => item.entry.data[f] !== undefined) ??
			Object.keys(item.entry.data).find((f) => Array.isArray(item.entry.data[f]));
		return field ? item.entry.data[field] : null;
	});
	const nodes: LinkNode[] = pages.map(({ item }, i) => ({
		path: item.path,
		title: entryTitle(item) || item.path,
		collection: item.collection,
		id: item.entry.id,
		updatedAt: item.entry.updatedAt,
		out: [...new Set(bodyLinks(bodies[i]).map((href) => internalPath(href, domain)).filter((p): p is string => Boolean(p)))],
	}));
	const orphaned = orphans(nodes);
	const titles = pages.map(({ item }) => (text(item.entry.seo?.title) || entryTitle(item)).toLowerCase());
	const seen = new Map<string, number>();
	for (const title of titles) if (title) seen.set(title, (seen.get(title) ?? 0) + 1);

	let checks = 0;
	const found: Found[] = [];
	const info: ContentInfo[] = [];
	pages.forEach(({ item, keyword }, i) => {
		const { entry, collection, path } = item;
		const h1 = entryTitle(item);
		const title = text(entry.seo?.title) || h1;
		const description = text(entry.seo?.description) || SUMMARY_FIELDS.map((f) => text(entry.data[f])).find(Boolean) || "";
		const check = (type: string, failed: boolean, detail = "", severity: Issue["severity"] = "warning") => {
			checks++;
			if (failed) found.push({ type, url: path, collection, entryId: entry.id, title: title || path, detail, severity });
		};
		check("title_missing", !title, "", "error");
		check("title_long", title.length > 60, `${title.length} characters`);
		check("description_missing", !description, "", "error");
		check("description_length", Boolean(description) && (description.length < 50 || description.length > 160), `${description.length} characters`);
		check("duplicate_title", (seen.get(titles[i]!) ?? 0) > 1, title, "error");
		check("slug_long", (entry.slug ?? "").length > MAX_SLUG, entry.slug ?? "");
		check("noindex", Boolean(entry.seo?.noIndex), "", "error");
		check("orphan", orphaned.has(path));
		if (sitemap) check("not_in_sitemap", !sitemap.has(path), path, "error");
		const body = bodies[i];
		const text_ = body === null || body === undefined ? "" : bodyToText(body);
		const aeo = aeoChecks({ text: text_, description });
		info.push({
			path,
			collection,
			id: entry.id,
			title: h1,
			seoTitle: title,
			description,
			words: text_.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length,
			headings: headingsOf(text_),
			internalLinks: nodes[i]!.out.filter((p) => p !== path).length,
			updatedAt: entry.updatedAt,
			aeoScore: aeo.score,
			aeo: aeo.checks,
		});
		// Entries without a body field are not judged on their body.
		if (body === null || body === undefined) return;
		const plain = text_;
		const words = plain.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
		const missingAlt = imagesWithoutAlt(body);
		check("thin_content", words < 300, `${words} words`);
		check("no_subheadings", !/^#{2,4}\s/m.test(plain));
		check("image_alt", missingAlt > 0, `${missingAlt} image(s)`);
		check("no_internal_links", !nodes[i]!.out.some((p) => p !== path));
		const generic = bodyAnchors(body).filter((a) => internalPath(a.href, domain) && isGenericAnchor(a.text));
		check("generic_anchor", generic.length > 0, generic.slice(0, 5).map((a) => `"${a.text.trim()}" → ${internalPath(a.href, domain)}`).join(", "));
		if (keyword) {
			check("keyword_title", !mentions(title, keyword), `"${keyword}"`);
			check("keyword_h1", !mentions(h1, keyword), `"${keyword}"`);
			check("keyword_intro", !mentions(firstParagraph(body), keyword), `"${keyword}"`);
		}
	});
	const score = checks ? Math.round(((checks - found.length) / checks) * 100) : 100;
	const texts = nodes.map((node, i) => ({ path: node.path, out: node.out, text: bodyToText(bodies[i]) }));
	return { found, nodes, score, texts, info };
}

/** Paths listed in the sitemap (and its first few child sitemaps). Null when it cannot be read. */
async function sitemapPaths(ctx: PluginContext, s: Settings): Promise<Set<string> | null> {
	if (!s.targetDomain || !ctx.http) return null;
	const read = async (url: string) => {
		const response = await ctx.http!.fetch(url, { signal: AbortSignal.timeout(6_000) });
		if (!response.ok) throw new Error(`HTTP ${response.status}`);
		return [...(await response.text()).matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1]!.replace(/&amp;/g, "&"));
	};
	try {
		const first = await read(`https://${s.targetDomain}/sitemap.xml`);
		const nested = first.filter((url) => url.endsWith(".xml"));
		// A partial index cannot establish that a URL is absent.
		if (nested.length > 5) return null;
		const rest = (await Promise.all(nested.map(read))).flat();
		if (rest.some(url => url.endsWith(".xml"))) return null;
		const urls = [...first.filter((url) => !url.endsWith(".xml")), ...rest];
		return urls.length ? new Set(urls.map(pagePath)) : null;
	} catch (error) {
		ctx.log.warn("Sitemap could not be read", { error: errorMessage(error) });
		return null;
	}
}

export async function runOnPage(ctx: PluginContext, initial = false): Promise<string> {
	const s = await loadSettings(ctx);
	const [{ entries, truncated }, sitemap, tracked, snapshots] = await Promise.all([
		listPublished(ctx, s.trackedCollections),
		initial ? null : sitemapPaths(ctx, s),
		queryAll(store(ctx).tracked, {}, 20000),
		queryAll(store(ctx).pages, {}, 2000),
	]);
	if (initial && !entries.length) return "No published pages yet";
	if (!entries.length) throw new Error("No published entries found. Check the selected collections, locale and site filter.");
	const keywords = new Map(tracked.map((row) => [row.id, row.data.keyword]));
	const result = onPageChecks(
		entries.map((item) => ({ item, keyword: keywords.get(`${item.collection}:${item.entry.id}`) ?? "" })),
		s.targetDomain,
		sitemap,
	);
	await saveIssues(ctx, "onpage", result.found);
	await ctx.kv.set(LINKS_KEY, result.nodes);
	await ctx.kv.set(CONTENT_KEY, result.info);
	const published = new Set(result.nodes.map((n) => n.path));
	// The busiest pages first, so the cap keeps the links worth most.
	const targets = snapshots
		.map((r) => r.data)
		.filter((p) => p.topQuery && published.has(p.path))
		.sort((a, b) => b.impressions - a.impressions)
		.map((p) => ({ path: p.path, query: p.topQuery }));
	await ctx.kv.set(LINK_IDEAS_KEY, linkIdeas(result.texts, targets));
	const notes = [truncated && "Stopped at the page limit.", initial ? "Initial content review. Run the audit to check the live sitemap." : !sitemap && (ctx.http ? "The sitemap could not be read, so it was not checked." : "Enable network access to include the sitemap.")];
	const summary: HealthSummary = {
		updatedAt: now(),
		score: result.score,
		pages: entries.length,
		counts: countByType(result.found),
		note: notes.filter(Boolean).join(" ") || undefined,
	};
	await ctx.kv.set(healthKey("onpage"), summary);
	await registerEntries(ctx, entries);
	await ctx.kv.delete("worker:inspected");
	return `Checked ${entries.length} page(s)`;
}

const REDIRECT_CHECKS = ["redirect_chain"];
const CANONICAL_CHECKS = ["canonical_chain", "canonical_to_broken", "canonical_to_redirect", "recursive_canonical"];

/** Turn the OnPage response into issues. */
export function crawlIssues(pages: CrawlPage[], links: CrawlLink[], chains: { chain?: CrawlLink[] }[]): Found[] {
	const issue = (type: string, url: string, detail = "", severity: Issue["severity"] = "warning"): Found => ({
		type,
		url,
		title: pagePath(url) || url,
		detail,
		severity,
	});
	const found = links.map((link) =>
		issue("broken_link", link.link_from ?? "", `${link.link_to ?? ""} (${link.page_to_status_code ?? "?"})`, "error"),
	);
	for (const { chain } of chains) {
		if (!chain?.length) continue;
		const path = [chain[0]!.link_from, ...chain.map((c) => c.link_to)].filter(Boolean).join(" → ");
		found.push(issue("redirect_chain", chain[0]!.link_from ?? "", path));
	}
	for (const page of pages) {
		const checks = page.checks ?? {};
		const failed = (names: string[]) => names.filter((name) => checks[name]);
		if (!chains.length && failed(REDIRECT_CHECKS).length) found.push(issue("redirect_chain", page.url));
		const canonical = failed(CANONICAL_CHECKS);
		if (canonical.length) found.push(issue("canonical_error", page.url, canonical.join(", "), "error"));
		if (page.duplicate_content) found.push(issue("duplicate_content", page.url));
		// Only judged for pages that loaded.
		if (page.status_code === 200 && checks.has_micromarkup === false) found.push(issue("no_structured_data", page.url));
		if (checks.has_micromarkup_errors) found.push(issue("no_structured_data", page.url, "Structured data has errors"));
		const hreflang = Object.keys(checks).filter((name) => name.includes("hreflang") && checks[name]);
		if (hreflang.length) found.push(issue("hreflang", page.url, hreflang.join(", ")));
	}
	return found;
}

interface CrawlState {
	id: string;
	startedAt: string;
	domain?: string;
}

/**
 * One step of the crawl: start it when due (monthly) or forced, otherwise collect a running one.
 */
export async function crawlStep(ctx: PluginContext, force = false): Promise<string> {
	const s = await loadSettings(ctx);
	if (!s.targetDomain || !hasTregToken(s)) return "Add a Treg token and a site URL in the CMS settings";
	const state = await ctx.kv.get<CrawlState>(CRAWL_STATE);
	if (state?.id) {
		const report = await crawlReport(ctx, s, state.id);
		if (!report) {
			if (Date.now() - Date.parse(state.startedAt) < 2 * 86_400_000) return "The crawl is still running";
			// Remembered, so the monthly schedule does not pay for another one right away.
			await ctx.kv.set(CRAWL_STATE, { id: "", startedAt: now() } satisfies CrawlState);
			return "The crawl did not finish in two days and was dropped";
		}
		const found = crawlIssues(report.pages, report.links, report.chains);
		await saveIssues(ctx, "crawl", found);
		const completedAt = now();
		const domain = state.domain ?? s.targetDomain;
		await recordCrawl(ctx, domain, {
			id: state.id,
			date: completedAt,
			score: report.score == null ? null : Math.max(0, Math.min(100, Math.round(report.score))),
			partial: report.partial,
		}, report.pages, found);
		await ctx.kv.set(healthKey("crawl"), {
			domain,
			updatedAt: completedAt,
			score: Math.round(report.score ?? 0),
			pages: report.pages.length,
			counts: countByType(found),
		} satisfies HealthSummary & { domain: string });
		await ctx.kv.delete(CRAWL_STATE);
		return `Crawl collected: ${found.length} issue(s)`;
	}
	const last = await ctx.kv.get<HealthSummary>(healthKey("crawl"));
	const latest = Math.max(Date.parse(last?.updatedAt ?? "") || 0, Date.parse(state?.startedAt ?? "") || 0);
	if (!force && Date.now() - latest < 30 * 86_400_000) return "No crawl due";
	await ctx.kv.set(CRAWL_STATE, { id: await startCrawl(ctx, s, CRAWL_PAGES), startedAt: now(), domain: s.targetDomain } satisfies CrawlState);
	return "Crawl started. Results arrive in a few minutes.";
}

/** Google's "good" limits: LCP 2.5s, INP 200ms, CLS 0.1. */
export function speedIssues(url: string, vitals: Vitals | null): Found[] {
	const issue = (type: string, detail: string, severity: Issue["severity"] = "warning"): Found => ({
		type,
		url,
		title: pagePath(url) || url,
		detail,
		severity,
	});
	if (!vitals) return [];
	const found: Found[] = [];
	const from = vitals.source === "field" ? "field data" : "lab run";
	if (vitals.lcp !== null && vitals.lcp > 2500) found.push(issue("slow_lcp", `${(vitals.lcp / 1000).toFixed(1)}s, ${from}`, vitals.lcp > 4000 ? "error" : "warning"));
	if (vitals.inp !== null && vitals.inp > 200) found.push(issue("slow_inp", `${vitals.inp}ms, ${from}`, vitals.inp > 500 ? "error" : "warning"));
	if (vitals.cls !== null && vitals.cls > 0.1) found.push(issue("high_cls", `${vitals.cls.toFixed(2)}, ${from}`, vitals.cls > 0.25 ? "error" : "warning"));
	if (vitals.score !== null && vitals.score < 50) found.push(issue("low_score", `Lab score ${vitals.score}`));
	return found;
}

type SpeedPages = Record<string, { checkedAt: string; passed: boolean | null }>;

/** Check one of the top pages by clicks that was not checked for a week. One per invocation: Lighthouse is slow. */
export async function speedStep(ctx: PluginContext, force = false): Promise<string> {
	const s = await loadSettings(ctx);
	const queue = providerFeed(ctx).requestSpeed;
	if (!s.pagespeedKey && (!s.speedWorkerDate || !queue)) return "Add the PageSpeed API key in Settings";
	if (!s.pagespeedKey && !force) return "Worker checks run on manual request only";
	const { items } = await store(ctx).pages.query({ orderBy: { clicks: "desc" }, limit: SPEED_PAGES });
	let urls = items.map((row) => row.data.url);
	// Without Search Console data, fall back to the published posts.
	if (!urls.length) urls = (await store(ctx).tracked.query({ limit: SPEED_PAGES })).items.map((r) => r.data.url).filter(Boolean);
	if (!urls.length) return "No pages to check yet";
	const state = (await ctx.kv.get<SpeedPages>(SPEED_STATE)) ?? {};
	const age = (url: string) => Date.parse(state[url]?.checkedAt ?? "") || 0;
	const url = [...urls].sort((a, b) => age(a) - age(b))[0]!;
	if (!force && Date.now() - age(url) < WEEK) return "No speed check due";
	if (!s.pagespeedKey && queue) return queue(url);
	let vitals: Vitals | null = null;
	let failure = "";
	try {
		vitals = (await cruxVitals(ctx, s, url)) ?? (await labVitals(ctx, s, url));
	} catch (error) {
		if (error instanceof RateLimitError) throw error;
		failure = errorMessage(error);
	}
	const found = speedIssues(url, vitals);
	if (vitals) await saveIssues(ctx, "speed", found, url);
	const next: SpeedPages = Object.fromEntries(urls.flatMap((u) => (state[u] ? [[u, state[u]!]] : [])));
	next[url] = { checkedAt: now(), passed: vitals ? !found.length : null };
	await ctx.kv.set(SPEED_STATE, next);
	const judged = Object.values(next).filter((p) => p.passed !== null);
	const issues = await queryAll(store(ctx).issues, { where: { level: "speed" } });
	await ctx.kv.set(healthKey("speed"), {
		updatedAt: now(),
		score: judged.length ? Math.round((judged.filter((p) => p.passed).length / judged.length) * 100) : 0,
		pages: judged.length,
		counts: countByType(issues.map((r) => r.data)),
		note: `${Object.keys(next).length} of ${urls.length} top pages checked.`,
	} satisfies HealthSummary);
	if (failure) throw new Error(failure);
	return `Checked ${pagePath(url)}`;
}

export async function importWorkerSpeed(ctx:PluginContext, sample:NonNullable<ProviderReport["speed"]>){
 const {url,observedAt,vitals}=sample;
 if(!ctx.site || new URL(url).origin!==ctx.site.url)return;
 const state = (await ctx.kv.get<SpeedPages>(SPEED_STATE)) ?? {};
 if(state[url] && state[url].checkedAt>=observedAt)return;
 const found=speedIssues(url,vitals);
 await saveIssues(ctx,"speed",found,url);
 const next={...state,[url]:{checkedAt:observedAt,passed:!found.length}};
 const judged=Object.values(next).filter(v=>v.passed!==null);
 const issues=await queryAll(store(ctx).issues,{where:{level:"speed"}});
 const source=vitals.source==="lab"?"Mobile PageSpeed score "+vitals.score+"/100":"CrUX mobile field data";
 await ctx.kv.set(healthKey("speed"),{
  updatedAt:observedAt, score:Math.round(100*judged.filter(r=>r.passed).length/judged.length),pages:judged.length,
  counts:countByType(issues.map(r=>r.data)),note:source+" · "+pagePath(url)+" · "+observedAt.slice(0,10)
 } satisfies HealthSummary);
 await ctx.kv.set(SPEED_STATE,next);
}

/** Inspect posts that were never inspected first, then the ones checked longest ago. */
export async function inspectStep(ctx: PluginContext, limit = 5): Promise<string> {
	const s = await loadSettings(ctx);
	if (!gscEnabled(s)) return syncWorkerInspections(ctx, true);
	const today = daysAgo(0);
	const used = await ctx.kv.get<{ date: string; count: number }>("inspect:count");
	const count = used?.date === today ? used.count : 0;
	const { tracked } = store(ctx);
	const { items } = await tracked.query({
		where: { inspectedAt: { lt: new Date(Date.now() - WEEK).toISOString() } },
		orderBy: { inspectedAt: "asc" },
		limit: Math.min(limit, INSPECT_PER_DAY - count),
	});
	if (count >= INSPECT_PER_DAY || !items.length) return "Nothing to inspect";
	await ctx.kv.set("inspect:count", { date: today, count: count + items.length });
	const token = await googleToken(ctx, s);
	const settled = await Promise.allSettled(items.map(({ data }) => inspectUrl(ctx, s, token, data.url)));
	for (const [i, { id, data }] of items.entries()) {
		const result = settled[i]!;
		await tracked.put(
			id,
			result.status === "fulfilled"
				? { ...data, index: result.value, inspectedAt: now(), lastError: "" }
				: { ...data, lastError: errorMessage(result.reason), inspectedAt: now() },
		);
	}
	const failed = settled.find((r) => r.status === "rejected");
	if (failed?.status === "rejected" && settled.every((r) => r.status === "rejected")) throw failed.reason;
	return `Inspected ${items.length} URL(s)`;
}

export async function checkSite(ctx:PluginContext) {
 const s = await loadSettings(ctx);
 const result=await checkPublished(ctx,s);
		const date=now();
		const domain=s.targetDomain;
		await saveIssues(ctx,"crawl",result.problems);
		await recordCrawl(ctx,domain,{id:"site-"+date,date,score:result.score,partial:result.partial},result.pages,result.problems);
		await ctx.kv.set(healthKey("crawl"),{domain,updatedAt:date,score:result.score,pages:result.pages.length,counts:countByType(result.problems),note:result.note});
		return result.note;
	}
