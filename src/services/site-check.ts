import type { PluginContext } from "emdash";
import { DomUtils, parseDocument } from "htmlparser2";
import { listPublished } from "../lib/content";
import { hashId, now } from "../lib/store";
import type { Settings, Issue } from "../types";
import type { CrawlPage } from "./treg";

type Row = { page: CrawlPage; problems: Omit<Issue, "firstSeen" | "level">[] };
type Progress = { fingerprint: string; started: string; rows: Row[] };
const key = "crawl:published-html";
const batch = 12;

async function html(response: Response) {
	if (!response.body || !response.headers.get("content-type")?.toLowerCase().includes("text/html"))
		throw new Error();
	const reader = response.body.getReader();
	const decoder = new TextDecoder();
	let size = 0,
		text = "";
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) return text + decoder.decode();
			size += value.byteLength;
			if (size > 2_000_000) throw new Error();
			text += decoder.decode(value, { stream: true });
		}
	} finally {
		await reader.cancel();
	}
}

async function check(ctx: PluginContext, url: string, signal: AbortSignal): Promise<Row> {
	const row: Row = { page: { url }, problems: [] };
	const issue = (type: string, detail: string, severity: "error" | "warning" = "error") =>
		row.problems.push({ url, title: new URL(url).pathname, type, detail, severity });
	try {
		const response = await ctx.http!.fetch(url, { signal });
		row.page.status_code = response.status;
		if (response.status !== 200) {
			await response.body?.cancel();
			issue("page_response", "The CMS received HTTP " + response.status);
			return row;
		}
		const nodes = parseDocument(await html(response)).children;
		const tags = (name: string) => DomUtils.getElementsByTagName(name, nodes);
		const meta = (name: string) =>
			tags("meta")
				.filter((n) => n.attribs.name?.toLowerCase() === name)
				.map((n) => n.attribs.content || "")
				.join(" ");
		const h1 = tags("h1").map((n) => DomUtils.textContent(n).trim());
		row.page.meta = { htags: { h1 } };
		if (!h1.some(Boolean)) issue("no_h1_tag", "No visible text in a main heading", "warning");
		if (!tags("title").some((n) => DomUtils.textContent(n).trim()))
			issue("title_missing", "Missing page title");
		if (!meta("description").trim()) issue("description_missing", "Missing meta description", "warning");
		if (
			/\b(noindex|none)\b/i.test(
				[meta("robots"), meta("googlebot"), response.headers.get("x-robots-tag")].join(" "),
			)
		)
			issue("noindex", "Check whether this page should be excluded", "warning");
		const canonical = tags("link").filter((n) => n.attribs.rel?.toLowerCase() === "canonical");
		const href = canonical[0]?.attribs.href;
		if (canonical.length !== 1 || !href || !URL.canParse(href, url) || new URL(href, url).href !== url)
			issue("canonical_error", "Expected one self-referencing canonical URL", "warning");
		if (
			!tags("script").some((n) => n.attribs.type === "application/ld+json") &&
			!DomUtils.findOne((n) => "itemscope" in n.attribs || "typeof" in n.attribs, nodes)
		)
			issue("no_structured_data", "No structured data found in the returned HTML", "warning");
	} catch {
		issue(
			"page_response",
			"The CMS could not read this page. Check access, redirects, timeout and response size.",
			"warning",
		);
	}
	return row;
}

/** Manual, same-origin HTML checks only. No form values, arbitrary URL fetches,
 * link following, redirects, tracking requests or stored response bodies. */
export async function checkPublished(ctx: PluginContext, s: Settings) {
	if (!ctx.http || !ctx.site?.url) throw new Error("Enable website network access for live HTML checks");
	const { entries, truncated } = await listPublished(ctx, s.trackedCollections);
	const urls = [
		...new Set(
			entries.flatMap(({ path }) => {
				if (!path.startsWith("/") || !URL.canParse(path, ctx.site!.url)) return [];
				const u = new URL(path, ctx.site!.url);
				return u.origin === ctx.site!.url && !u.username && !u.password && !u.search && !u.hash
					? [u.href]
					: [];
			}),
		),
	].sort();
	if (!urls.length) throw new Error("No published pages to check");
	const fingerprint = hashId(JSON.stringify(urls));
	const cached = await ctx.kv.get<Progress>(key);
	const progress =
		cached?.fingerprint === fingerprint && Date.parse(cached.started) > Date.now() - 3600000
			? cached
			: { fingerprint, started: now(), rows: [] as Row[] };
	const stop = Math.min(progress.rows.length + batch, urls.length);
	const deadline = AbortSignal.timeout(14000);
	while (progress.rows.length < stop && !deadline.aborted) {
		const offset = progress.rows.length;
		const signal = AbortSignal.any([deadline, AbortSignal.timeout(4500)]);
		const checked = await Promise.all(
			urls.slice(offset, Math.min(stop, offset + 3)).map((url) => check(ctx, url, signal)),
		);
		progress.rows.push(...checked);
	}
	const partial = progress.rows.length < urls.length;
	if (partial) await ctx.kv.set(key, progress);
	else await ctx.kv.delete(key);
	const pages = progress.rows.map((r) => r.page);
	const problems = progress.rows.flatMap((r) => r.problems);
	const score = Math.round((100 * progress.rows.filter((r) => !r.problems.length).length) / pages.length);
	const note =
		"Published HTML checked on " +
		pages.length +
		" of " +
		urls.length +
		" pages. Score is the share with no findings." +
		(partial ? " Click Check live pages to continue." : "") +
		(truncated ? " CMS page limit reached." : "");
	return { pages, problems, score, note, partial: partial || truncated };
}
