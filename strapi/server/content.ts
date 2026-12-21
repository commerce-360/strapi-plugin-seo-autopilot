import type { Core } from "@strapi/strapi";
import type { Mapping, Site } from "./config";
import { entryPath } from "../../src/lib/content";

// Strapi Blocks are projected into Markdown for analysis only. Never write that
// projection back over a structured field.
export function toText(value: unknown): string {
	if (typeof value === "string") return value;
	if (!Array.isArray(value)) return "";
	return value
		.map((node) => {
			if (!node || typeof node !== "object") return "";
			const children = Array.isArray(node.children) ? node.children : [];
			const text = children
				.map((c: any) =>
					c?.type === "link"
						? "[" + toText([c]) + "](" + String(c.url) + ")"
						: typeof c?.text === "string"
							? c.text
							: toText([c]),
				)
				.join("");
			if (node.type === "heading")
				return "#".repeat(Math.max(1, Math.min(6, Number(node.level) || 2))) + " " + text;
			if (node.type === "image")
				return "![" + (node.image?.alternativeText || "") + "](" + (node.image?.url || "") + ")";
			return text;
		})
		.join("\n\n");
}

export function documents(strapi: Core.Strapi, site: Site) {
	function mapping(alias: string) {
		if (!Object.hasOwn(site.collections, alias)) throw new Error("Collection is outside this site");
		const m = site.collections[alias];
		const model = strapi.contentTypes[m.uid as keyof typeof strapi.contentTypes];
		if (!model || model.kind !== "collectionType") throw new Error("Unknown Strapi collection");
		const attributes: Record<string, any> = model.attributes;
		const fields = {
			title: m.title ?? "title",
			slug: m.slug ?? "slug",
			description: m.description ?? "description",
			body: m.body ?? "body",
		};
		const readable = (key: string) =>
			attributes[key] &&
			!attributes[key].private &&
			["string", "uid", "text", "richtext", "blocks", "boolean"].includes(attributes[key].type);
		const selected = Object.values(fields).concat("noIndex", "canonicalUrl").filter(readable);
		if (!readable(fields.title) || (m.path.includes("{slug}") && !readable(fields.slug))) {
			throw new Error("Map a readable title and URL field for " + alias);
		}
		if (
			Object.keys(m.scope ?? {}).some(
				(key) =>
					!Object.hasOwn(attributes, key) ||
					attributes[key].private ||
					!["string", "uid", "enumeration", "integer", "boolean", "biginteger"].includes(
						attributes[key].type,
					),
			)
		) {
			throw new Error("Use a non-private scalar field for the site scope");
		}
		const api = strapi.documents(m.uid as any) as any;
		const drafts = !!model.options?.draftAndPublish;
		const locale = m.locale ? { locale: m.locale } : {};
		const options = {
			...locale,
			fields: [
				...new Set([...selected, ...(m.locale === "*" ? ["locale"] : []), "updatedAt", "publishedAt"]),
			],
			filters: m.projection?.filters ?? m.scope ?? {},
			...(m.projection ? { populate: m.projection.populate } : {}),
		};
		return { m, fields, attributes, readable, api, drafts, locale, options };
	}
	async function getCollection(alias: string) {
		if (!Object.hasOwn(site.collections, alias)) return null;
		const { m, fields, readable } = mapping(alias);
		return {
			slug: alias,
			titleField: "title",
			urlPattern: m.path,
			hasSeo: false,
			fields: Object.entries(fields)
				.filter(([name, f]) => readable(f) || (name === "body" && m.projection))
				.map(([slug]) => ({
					slug,
					type: slug === "body" ? "text" : "string",
					required: slug === "title",
				})),
		};
	}
	function project(alias: string, raw: Record<string, any>) {
		const { m, fields, readable } = mapping(alias);
		const data: Record<string, unknown> = {};
		for (const [name, f] of Object.entries(fields)) {
			if (readable(f)) data[name] = name === "body" ? toText(raw[f]) : raw[f];
		}
		if (m.projection) data.body = m.projection.body(raw);
		const slug = String(data.slug ?? raw.documentId).replace(/^\/+/, "");
		return {
			id: m.locale === "*" ? raw.documentId + "@" + raw.locale : raw.documentId,
			slug,
			data,
			status: raw.publishedAt ? "published" : "draft",
			seo: {
				title: data.title,
				description: data.description,
				canonical: readable("canonicalUrl") ? (raw.canonicalUrl ?? null) : null,
				noIndex: raw.noIndex === true,
			},
			publishedAt: raw.publishedAt,
			updatedAt: raw.updatedAt,
			locale: raw.locale,
		};
	}
	async function find(alias: string, id: string, published = false) {
		const { api, options, drafts } = mapping(alias);
		const [documentId, lang] = options.locale === "*" ? id.split("@") : [id];
		if (options.locale === "*" && (!lang || !/^[a-zA-Z0-9-]+$/.test(lang))) return null;
		const raw = await api.findFirst({
			...options,
			...(lang ? { locale: lang } : {}),
			filters: { $and: [options.filters, { documentId }] },
			status: drafts && !published ? "draft" : "published",
		});
		return raw ? project(alias, raw) : null;
	}
	async function get(alias: string, id: string) {
		const draft = await find(alias, id);
		if (!draft || draft.status === "published") return draft;
		const published = await find(alias, id, true);
		return published && JSON.stringify(published.data) === JSON.stringify(draft.data) ? published : draft;
	}
	async function list(alias: string, { cursor, limit = 50 }: { cursor?: string; limit?: number }) {
		const { api, options } = mapping(alias);
		const start = Number(cursor ?? 0);
		const rows = await api.findMany({
			...options,
			status: "published",
			sort: options.locale === "*" ? ["documentId:asc", "locale:asc"] : "documentId:asc",
			start,
			limit: limit + 1,
		});
		return {
			items: rows.slice(0, limit).map((r: any) => project(alias, r)),
			cursor: rows.length > limit ? String(start + limit) : undefined,
		};
	}
	async function getPublicUrl(alias: string, id: string) {
		const entry = await find(alias, id, true);
		const schema = await getCollection(alias);
		if (!entry || !schema) return null;
		const url = new URL(entryPath(schema, entry), site.origin);
		if (url.origin !== site.origin) throw new Error("The URL must belong to its configured site");
		return url.href;
	}
	function writable(alias: string, publishing = false) {
		const obj = mapping(alias);
		if (
			site.auditOnly ||
			(obj.m.projection && !obj.m.projection.draft) ||
			!obj.drafts ||
			!obj.m.drafts ||
			(publishing && !obj.m.publish)
		)
			throw new Error("This collection requires manual review in Strapi");
		if (
			!obj.m.projection &&
			(!obj.readable(obj.fields.body) || !["text", "richtext"].includes(obj.attributes[obj.fields.body].type))
		) {
			throw new Error("Writable mappings require a text or richtext body");
		}
		return obj;
	}
	function toFields(alias: string, values: Record<string, unknown>) {
		const { fields, attributes, readable, m } = writable(alias);
		const data: Record<string, unknown> = {};
		for (const [key, f] of Object.entries(fields)) {
			if (!(key in values) || !readable(f)) continue;
			if (attributes[f].type === "blocks") throw new Error("Draft writing requires a Markdown or text field");
			data[f] = values[key];
		}
		return { ...data, ...m.scope };
	}
	function address(m: Mapping, id: string) {
		if (m.locale !== "*") return { documentId: id, ...(m.locale ? { locale: m.locale } : {}) };
		const [documentId, locale, ...extra] = id.split("@");
		if (!documentId || !locale || extra.length || !/^[a-zA-Z0-9-]+$/.test(locale))
			throw new Error("Specify one document locale");
		return { documentId, locale };
	}
	async function create(alias: string, data: Record<string, unknown>) {
		const { api, m, locale } = writable(alias);
		const result = await api.create({
			...(m.locale === "*" ? { locale: m.projection!.defaultLocale } : locale),
			status: "draft",
			data: m.projection ? await m.projection.draft!(data) : toFields(alias, data),
		});
		if (!m.projection) return project(alias, result);
		const item = await find(
			alias,
			m.locale === "*" ? result.documentId + "@" + result.locale : result.documentId,
		);
		if (!item) throw new Error("Created draft is outside the website");
		return item;
	}
	async function update(alias: string, id: string, data: Record<string, unknown>) {
		const { api, m } = writable(alias);
		if (!(await find(alias, id))) throw new Error("Draft not found on this site");
		const result = await api.update({
			...address(m, id),
			status: "draft",
			data: m.projection ? await m.projection.draft!(data, id) : toFields(alias, data),
		});
		return m.projection ? find(alias, id) : project(alias, result);
	}
	async function getVersioned(alias: string, id: string) {
		const item = await find(alias, id);
		return item && { item, _rev: item.updatedAt };
	}
	async function publish(alias: string, id: string, opts: { _rev: string }) {
		const { api, m } = writable(alias, true);
		const draft = await find(alias, id);
		if (!draft || !opts._rev || draft.updatedAt !== opts._rev)
			throw new Error("The draft changed. Review it again.");
		const target = address(m, id);
		await m.projection?.beforePublish?.(target.documentId, target.locale);
		return api.publish(target);
	}
	return {
		schema: { getCollection },
		content: { list, get, getPublicUrl, getVersioned, create, update, publish },
	};
}
