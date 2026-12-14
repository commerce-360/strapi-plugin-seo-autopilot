import type { PluginContext } from "emdash";
import { pagePath } from "../lib/format";
import { store } from "../lib/store";
import { readAuditArchive } from "../services/audit-history";
import { LINKS_KEY } from "../services/health";
import { keywordId, lastRefresh } from "../services/keywords";
import type { LinkNode } from "../types";
import type { ChecklistEvidence, ChecklistResearch } from "./post-checklist-evidence-types";

export async function readChecklistEvidence(
	ctx: PluginContext, domain: string, path: string, keyword: string, competitors: ChecklistResearch | null,
): Promise<ChecklistEvidence> {
	const [links, archive, refresh] = await Promise.all([
		ctx.kv.get<LinkNode[]>(LINKS_KEY),
		readAuditArchive(ctx, domain),
		keyword ? lastRefresh(ctx) : null,
	]);
	const crawled = archive.report?.pages.find((page) => page.statusCode === 200 && pagePath(page.url) === path);
	const record = keyword && refresh?.domain === domain ? await store(ctx).keywords.get(keywordId(keyword)) : undefined;
	return { competitors, links, crawled, keywordRecord: record && pagePath(record.url) === path ? record : undefined };
}
