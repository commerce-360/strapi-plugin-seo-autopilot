import type { CollectionSchemaInfo, ContentAccess, PluginContentItem, PluginContext } from "emdash";
import type { Brief, DraftBlock, PageRef } from "../types";
import { type BodyFormat, slugify, toMarkdown, toPortableText } from "./blocks";
import { errorMessage } from "./http";

export const BODY_FIELDS = ["content", "body"];
export const SUMMARY_FIELDS = ["description", "excerpt", "summary"];

export function findBodyField(schema: CollectionSchemaInfo): { slug: string; format: BodyFormat } {
	const fields = schema.fields;
	const portable =
		fields.find((f) => f.type === "portableText" && BODY_FIELDS.includes(f.slug)) ??
		fields.find((f) => f.type === "portableText");
	if (portable) return { slug: portable.slug, format: "portableText" };
	const text = fields.find((f) => f.type === "text" && BODY_FIELDS.includes(f.slug));
	if (text) return { slug: text.slug, format: "text" };
	throw new Error(`Collection "${schema.slug}" has no body field (Portable Text, or text named content/body)`);
}

export async function getEntry(ctx: PluginContext, collection: string, id: string): Promise<PluginContentItem> {
	const entry = await ctx.content!.get(collection, id);
	if (!entry) throw new Error(`Entry ${collection}/${id} was not found`);
	return entry;
}

/** Bounded to keep one request short. */
export const MAX_ENTRIES = 200;

export interface PublishedEntry {
	collection: string;
	entry: PluginContentItem;
	/** Public path, from the collection's URL pattern. */
	path: string;
	schema: CollectionSchemaInfo;
}

export function entryPath(schema: Pick<CollectionSchemaInfo, "slug" | "urlPattern">, entry: { id: string; slug: string | null }) {
	const pattern = schema.urlPattern || `/${schema.slug}/{slug}`;
	const path = pattern.replace("{slug}", entry.slug ?? entry.id).replace("{id}", entry.id);
	return path.replace(/\/+$/, "") || "/";
}

export async function listPublished(ctx: PluginContext, collections: string[]) {
	const entries: PublishedEntry[] = [];
	let truncated = collections.length > 5;
	for (const collection of collections.slice(0, 5)) {
		const schema = await ctx.schema!.getCollection(collection);
		if (!schema) continue;
		let cursor: string | undefined;
		do {
			if (entries.length >= MAX_ENTRIES) {
				truncated = true;
				break;
			}
			const result = await ctx.content!.list(collection, { where: { status: "published" }, limit: 50, cursor });
			for (const entry of result.items) entries.push({ collection, entry, schema, path: entryPath(schema, entry) });
			cursor = result.cursor;
		} while (cursor);
	}
	return { entries, truncated };
}

export const entryTitle = ({ entry, schema }: PublishedEntry) => {
	const value = entry.data[schema.titleField ?? "title"];
	return typeof value === "string" ? value.trim() : "";
};

/** Published pages as link targets, for prompts. */
export async function publishedPages(ctx: PluginContext, collections: string[]): Promise<PageRef[]> {
	const { entries } = await listPublished(ctx, collections);
	return entries.map((item) => ({ title: entryTitle(item) || item.path, url: item.path }));
}

/** Save an article as a new draft. Never updates existing entries. */
export async function createDraft(
	ctx: PluginContext,
	collection: string,
	brief: Brief,
	blocks: DraftBlock[],
): Promise<{ id: string; slug: string | null }> {
	const schema = await ctx.schema!.getCollection(collection);
	if (!schema) throw new Error(`Collection "${collection}" does not exist`);
	const body = findBodyField(schema);
	const titleField = schema.titleField ?? "title";
	const data: Record<string, unknown> = {
		[titleField]: brief.title,
		[body.slug]: body.format === "portableText" ? toPortableText(blocks) : toMarkdown(blocks),
	};
	for (const field of schema.fields) {
		if (SUMMARY_FIELDS.includes(field.slug)) data[field.slug] = brief.metaDescription;
		// Sites that store dates as strings (YYYY-MM-DD). The entry stays a draft.
		if (field.slug === "publish_date" && field.type === "string") data[field.slug] = new Date().toISOString().slice(0, 10);
	}
	const missing = schema.fields.filter((f) => f.required && data[f.slug] === undefined && f.default === undefined);
	if (missing.length) {
		throw new Error(`Cannot create a draft: required fields without a value: ${missing.map((f) => f.slug).join(", ")}`);
	}
	if (schema.hasSeo) data.seo = { title: brief.seoTitle, description: brief.metaDescription };

	const content = ctx.content as Required<ContentAccess>;
	const slug = slugify(brief.slug || brief.title);
	let created;
	try {
		created = await content.create(collection, { ...data, slug });
	} catch (error) {
		// Some EmDash hosts validate plugin write payloads as collection fields and
		// generate the slug themselves. Retry only this pre-write validation error.
		if (errorMessage(error) !== `slug: unknown field on collection '${collection}'`) throw error;
		const draft = await content.create(collection, data);
		return { id: draft.id, slug: draft.slug };
	}
	if (!slug || created.slug === slug) return { id: created.id, slug: created.slug };
	// Some hosts derive the slug from the title on create; try to set ours.
	try {
		await content.update(collection, created.id, { slug });
		return { id: created.id, slug };
	} catch (error) {
		ctx.log.warn("Could not set the draft slug", { collection, error: String(error) });
		return { id: created.id, slug: created.slug };
	}
}
