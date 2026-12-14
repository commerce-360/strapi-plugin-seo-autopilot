import type { PluginContext } from "emdash";
import { bodyToText, cleanText } from "../lib/blocks";
import { BODY_FIELDS, entryTitle, listPublished } from "../lib/content";
import type { Job, PageRef, Settings } from "../types";
import type { WriterEvidence } from "./writer-types";

export async function collectWriterEvidence(ctx: PluginContext, settings: Settings, job: Job) {
	const { entries } = await listPublished(ctx, settings.trackedCollections);
	const terms = [...new Set([job.keyword, ...job.cluster.map(({ keyword }) => keyword)]
		.join(" ").toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [])].slice(0, 35);
	const links: PageRef[] = [];
	const candidates: (Omit<WriterEvidence, "id"> & { score: number })[] = [];
	for (const entry of entries) {
		const { path: url, schema } = entry;
		const title = entryTitle(entry) || url;
		links.push({ title, url });
		const body = schema.fields.find((field) => BODY_FIELDS.includes(field.slug)) ??
			schema.fields.find((field) => field.type === "portableText");
		const passages = bodyToText(body && entry.entry.data[body.slug]).slice(0, 24_000).split(/\n+/);
		const scored = passages.map((value) => {
			const passage = cleanText(value).slice(0, 520);
			const searchable = passage.toLowerCase();
			const score = terms.filter((term) => searchable.includes(term)).length;
			return { title, url, passage, score };
		}).filter(({ passage, score }) => passage.length >= 60 && score > 0);
		candidates.push(...scored.sort((a, b) => b.score - a.score).slice(0, 2));
	}
	const unique = new Set<string>();
	const evidence: WriterEvidence[] = [];
	for (const candidate of candidates.sort((a, b) => b.score - a.score)) {
		if (unique.has(candidate.passage)) continue;
		const { url, title, passage } = candidate;
		unique.add(passage);
		evidence.push({ id: `source-${evidence.length + 1}`, url, title, passage });
		if (evidence.length === 10) break;
	}
	return { links, evidence };
}

export function evidenceText(evidence: WriterEvidence[]): string {
	return evidence.map(({ id, title, url, passage }) => `[${id}] ${title} (${url}): ${passage}`).join("\n") || "(none)";
}
