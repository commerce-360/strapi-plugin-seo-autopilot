import type { PluginContext } from "emdash";
import { queryAll, store } from "../lib/store";
import type { ResearchHistoryPage, SavedResearch } from "../research-history-types";
import { describeCluster } from "./research";

export async function readResearchHistory(ctx: PluginContext, cursor?: string): Promise<ResearchHistoryPage> {
	const page = await store(ctx).research.query({ orderBy: { createdAt: "desc" }, limit: 8, cursor });
	return {
		items: page.items.map(({ id, data }) => ({
			id,
			data: { createdAt: data.createdAt, seed: data.seed, source: data.source, keywordCount: data.keywords.length },
		})),
		cursor: page.hasMore ? page.cursor : undefined,
	};
}

export async function readSavedResearch(ctx: PluginContext, id?: string): Promise<SavedResearch | null> {
	if (!id) return null;
	const db = store(ctx);
	const data = await db.research.get(id);
	if (!data) return null;
	const queries = await queryAll(db.queries);
	const ranking = new Map(queries.map(({ data: snapshot }) => [snapshot.query.toLowerCase(), snapshot]));
	const topics = (data.clusters ?? []).map((cluster, index) => describeCluster(cluster, `${id}|${index}`, ranking));
	return { research: { id, data }, topics: topics.sort((a, b) => b.volume - a.volume) };
}
