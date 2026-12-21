/** One record per published post: keyword, rank tracking and index status. */
import type { PluginContext } from "emdash";
import { entryTitle, type PublishedEntry } from "../lib/content";
import { now, store } from "../lib/store";
import type { TrackedPost } from "../types";

export interface PostInfo {
	id: string;
	slug: string;
	title: string;
}

/** Hook events carry fields either flat or under `data`, depending on the caller. */
export function postInfo(content: Record<string, unknown>): PostInfo {
	const data = (typeof content.data === "object" && content.data ? content.data : content) as Record<
		string,
		unknown
	>;
	const text = (value: unknown) => (typeof value === "string" ? value : "");
	return {
		id: text(content.id),
		slug: text(content.slug) || text(data.slug),
		title: text(data.title) || text(content.title),
	};
}

async function publicUrl(ctx: PluginContext, collection: string, post: PostInfo): Promise<string> {
	const url = await ctx.content?.getPublicUrl?.(collection, post.id).catch(() => null);
	return ctx.url(url ? new URL(url, "http://local").pathname : `/${collection}/${post.slug}`);
}

/** Returns true when the post was new. An existing keyword is kept. */
export async function register(ctx: PluginContext, collection: string, post: PostInfo): Promise<boolean> {
	if (!post.id) return false;
	const { tracked } = store(ctx);
	const key = `${collection}:${post.id}`;
	const existing = await tracked.get(key);
	const url = await publicUrl(ctx, collection, post);
	if (existing) {
		// A republished post is inspected again soon.
		await tracked.put(key, {
			...existing,
			slug: post.slug,
			url,
			title: post.title || existing.title,
			inspectedAt: "",
		});
		return false;
	}
	// Set when the Writer saved this draft. Otherwise the next Search Console sync fills in the top query.
	const hint = await ctx.kv.get<string>(`keyword:${key}`);
	await tracked.put(key, initial(collection, post, url, hint));
	return true;
}

function initial(
	collection: string,
	post: PostInfo,
	url: string,
	hint: string | null | undefined,
): TrackedPost {
	return {
		collection,
		entryId: post.id,
		slug: post.slug,
		title: post.title || post.slug,
		url,
		keyword: hint ?? "",
		keywordManual: Boolean(hint),
		tracking: false,
		position: null,
		delta7: null,
		delta30: null,
		history: [],
		taskId: "",
		inspectedAt: "",
		createdAt: now(),
		lastCheckedAt: "",
	};
}

/** Add published posts that have no record yet, and complete records from older versions. */
export async function registerEntries(ctx: PluginContext, entries: PublishedEntry[]): Promise<number> {
	const { tracked } = store(ctx);
	const stored = await tracked.getMany(entries.map((item) => item.collection + ":" + item.entry.id));
	const missing = entries.filter((item) => !stored.has(item.collection + ":" + item.entry.id));
	for (let n = 0; n < missing.length; n += 50) {
		const batch = missing.slice(n, n + 50);
		const rows = await Promise.all(
			batch.map(async (item) => {
				const id = item.collection + ":" + item.entry.id;
				const hint = await ctx.kv.get<string>("keyword:" + id);
				return {
					id,
					data: initial(
						item.collection,
						{ id: item.entry.id, slug: item.entry.slug ?? "", title: entryTitle(item) },
						ctx.url(item.path),
						hint,
					),
				};
			}),
		);
		await tracked.putMany(rows);
	}
	// Records written before 0.3.0 lack the fields the new queries filter on.
	const old = [...stored].filter(([, data]) => data.inspectedAt === undefined);
	for (const [id, data] of old)
		await tracked.put(id, { ...data, tracking: false, taskId: "", inspectedAt: "" });
	return missing.length;
}
