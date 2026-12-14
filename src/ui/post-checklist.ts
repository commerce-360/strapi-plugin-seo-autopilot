import type { PluginContext } from "emdash";
import { BODY_FIELDS, entryPath, getEntry, SUMMARY_FIELDS } from "../lib/content";
import { loadSettings } from "../lib/settings";
import { store } from "../lib/store";
import { EDITOR_COLLECTIONS } from "../manifest";
import { readChecklistEvidence } from "./post-checklist-evidence";
import type { ChecklistResearch } from "./post-checklist-evidence-types";
import { checklistSections } from "./post-checklist-sections";
import type { PostChecklistSection } from "./post-checklist-types";

const asRecord = (value: unknown): Record<string, unknown> =>
	value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

export async function postChecklist(ctx: PluginContext, input: unknown): Promise<PostChecklistSection[]> {
	const { collection, entryId, fields } = asRecord(input);
	if (typeof collection !== "string" || !EDITOR_COLLECTIONS.includes(collection) || typeof entryId !== "string" || !entryId) {
		throw new Error("Open a saved post to see its checklist");
	}
	const key = `${collection}:${entryId}`;
	const [saved, schema, settings, tracked, writerKeyword, competitors] = await Promise.all([
		getEntry(ctx, collection, entryId),
		ctx.schema!.getCollection(collection),
		loadSettings(ctx),
		store(ctx).tracked.get(key),
		ctx.kv.get<string>(`keyword:${key}`),
		ctx.kv.get<ChecklistResearch>(`competitors:${key}`),
	]);
	if (!schema) throw new Error("Could not read the post fields");
	const draft = asRecord(fields);
	const data = { ...saved.data };
	for (const field of [schema.titleField ?? "title", ...SUMMARY_FIELDS, ...BODY_FIELDS]) {
		if (Object.hasOwn(draft, field)) data[field] = draft[field];
	}
	const bodyField = BODY_FIELDS.find((field) => data[field] !== undefined);
	const body = (bodyField ? data[bodyField] : undefined) ?? "";
	const seo = { ...saved.seo };
	for (const field of ["title", "description"] as const) {
		const value = draft[`seo.${field}`];
		if (typeof value === "string" || value === null) seo[field] = value;
	}
	const path = entryPath(schema, saved);
	const keyword = competitors?.keyword || tracked?.keyword || writerKeyword || "";
	const evidence = await readChecklistEvidence(ctx, settings.targetDomain, path, keyword, competitors);
	const slug = typeof draft.slug === "string" ? draft.slug : saved.slug;
	return checklistSections({
		item: { collection, path, schema, entry: { ...saved, slug, data: { ...data, content: body }, seo } },
		keyword,
	}, settings.targetDomain, evidence);
}
