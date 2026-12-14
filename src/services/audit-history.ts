import type { PluginContext } from "emdash";
import { auditCategories, auditPageKey, topAuditIssues } from "../lib/audit";
import type { AuditArchive, AuditedPage, AuditRun, PageHealth } from "../lib/audit-types";
import { hashId, updateKv } from "../lib/store";
import type { Issue } from "../types";
import type { CrawlPage } from "./treg";

const archiveKey = (domain: string) => `health:crawl-history:${domain}`;
const emptyArchive: AuditArchive = { runs: [], report: null };

export async function readAuditArchive(ctx: PluginContext, domain: string) {
	return (domain && await ctx.kv.get<AuditArchive>(archiveKey(domain))) || emptyArchive;
}

export async function recordCrawl(
	ctx: PluginContext,
	domain: string,
	result: Pick<AuditRun, "id" | "date" | "score" | "partial">,
	pages: CrawlPage[],
	issues: Pick<Issue, "url" | "type" | "severity">[],
) {
	const health = new Map<string, PageHealth>();
	for (const issue of issues) {
		if (!issue.url) continue;
		const path = auditPageKey(issue.url);
		if (issue.severity === "error") health.set(path, "withIssues");
		else if (!health.has(path)) health.set(path, "needsImprovement");
	}
	const audited: AuditedPage[] = pages.map(({ url, status_code, meta, checks }) => ({
		url,
		statusCode: status_code,
		h1Count: Array.isArray(meta?.htags?.h1) ? meta.htags.h1.length : checks?.no_h1_tag ? 0 : undefined,
		imageBytes: meta?.images_size,
		inboundLinks: meta?.inbound_links_count,
		health: (status_code ?? 0) >= 400 ? "withIssues" : health.get(auditPageKey(url)) ?? "healthy",
	}));
	const run: AuditRun = {
		...result,
		pageCount: audited.length,
		coverage: hashId(JSON.stringify(pages.map(({ url }) => auditPageKey(url)).sort())),
		categories: auditCategories(issues),
	};
	const report = { runId: run.id, pages: audited, topIssues: topAuditIssues(issues) };
	await updateKv(ctx, archiveKey(domain), emptyArchive, (archive) => {
		const runs = [...archive.runs.filter(({ id }) => id !== run.id), run]
			.sort((a, b) => a.date.localeCompare(b.date))
			.slice(-1000);
		return { runs, report: runs.at(-1)?.id === run.id ? report : archive.report };
	});
}
