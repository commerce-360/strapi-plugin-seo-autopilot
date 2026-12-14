import type { PluginContext, StorageCollection } from "emdash";
import type { Guideline, Issue, Job, KeywordRecord, Mention, PageSnapshot, Proposal, QuerySnapshot, Research, Spend, TrackedPost } from "../types";

function collection<T>(ctx: PluginContext, name: string): StorageCollection<T> {
	return (ctx.storage as unknown as Record<string, StorageCollection<T>>)[name]!;
}

export const store = (ctx: PluginContext) => ({
	tracked: collection<TrackedPost>(ctx, "tracked"),
	research: collection<Research>(ctx, "research"),
	jobs: collection<Job>(ctx, "jobs"),
	proposals: collection<Proposal>(ctx, "proposals"),
	guidelines: collection<Guideline>(ctx, "guidelines"),
	pages: collection<PageSnapshot>(ctx, "pages"),
	queries: collection<QuerySnapshot>(ctx, "queries"),
	issues: collection<Issue>(ctx, "issues"),
	spend: collection<Spend>(ctx, "spend"),
	keywords: collection<KeywordRecord>(ctx, "keywords"),
	mentions: collection<Mention>(ctx, "mentions"),
});

export const now = () => new Date().toISOString();

/** Every row of a query, 100 at a time. */
export async function queryAll<T>(
	source: StorageCollection<T>,
	options: Parameters<StorageCollection<T>["query"]>[0] = {},
	max = 500,
): Promise<{ id: string; data: T }[]> {
	const rows: { id: string; data: T }[] = [];
	let cursor: string | undefined;
	do {
		const page = await source.query({ ...options, limit: 100, cursor });
		rows.push(...page.items);
		cursor = page.cursor;
	} while (cursor && rows.length < max);
	return rows.slice(0, max);
}

/** Replace a set of rows: write the new ones, then drop the ids that are gone. */
export async function replaceRows<T>(source: StorageCollection<T>, old: string[], rows: { id: string; data: T }[]): Promise<void> {
	for (let i = 0; i < rows.length; i += 50) await source.putMany(rows.slice(i, i + 50));
	const keep = new Set(rows.map((row) => row.id));
	const gone = old.filter((id) => !keep.has(id));
	for (let i = 0; i < gone.length; i += 50) await source.deleteMany(gone.slice(i, i + 50));
}

/** Short stable id for a long key such as a URL (FNV-1a, two seeds). */
export function hashId(text: string): string {
	const fnv = (seed: number) => {
		let hash = seed;
		for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
		return (hash >>> 0).toString(36);
	};
	return `${fnv(0x811c9dc5)}-${fnv(0x01234567)}`;
}

export const newId = () => `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;

/** Change one KV value without losing a concurrent write. `change` may run more than once. */
export async function updateKv<T>(ctx: PluginContext, key: string, initial: T, change: (value: T) => T): Promise<T> {
	for (let attempt = 0; attempt < 5; attempt++) {
		const current = await ctx.kv.getVersioned<T>(key);
		const next = change(current ? current.value : initial);
		if ((await ctx.kv.compareAndSet(key, current?.revision ?? null, next)).applied) return next;
	}
	throw new Error("Could not save, the data kept changing. Try again.");
}
