/** Compare a post with current competitors and propose additions. Never writes to content. */
import type { PluginContext } from "emdash";
import { cleanText, outlineSummary, parseBlocks } from "../lib/blocks";
import { newId, now, store } from "../lib/store";
import type { PageOutline, Proposal, Serp, Settings } from "../types";
import { REFRESH_RULES } from "../lib/article-guidance";
import { BLOCKS_SCHEMA, guidelineText, UNTRUSTED_NOTE } from "./ai-writer";
import { array, complete, object, string } from "./llm";

const MAX_GUIDELINES = 30;

export async function analyzePost(
	ctx: PluginContext,
	s: Settings,
	input: { postKey: string; keyword: string; title: string; description: string; body: string; serp: Serp; pages: PageOutline[] },
): Promise<Proposal> {
	const result = await complete<Omit<Proposal, "createdAt" | "keyword"> & { lessons: string[] }>(ctx, s, {
		system: `You are an SEO editor. Write in language "${s.languageCode}". Propose only changes the evidence supports. Do not invent facts. ${UNTRUSTED_NOTE}`,
		maxTokens: 5000,
		schema: object({
			summary: string,
			missing: array(object({ heading: string, reason: string, blocks: BLOCKS_SCHEMA })),
			outdated: array(object({ section: string, reason: string })),
			title: string,
			metaDescription: string,
			lessons: array(string),
		}),
		user: `Target keyword: "${input.keyword}".
${REFRESH_RULES}
Find missing subtopics (at most 3, each with ready-to-insert blocks of about 120-180 words starting with a level 2 heading), outdated sections and weak search intent alignment (describe in summary).
title and metaDescription: improved values, or empty strings if the current ones are good. A rewritten title is 50 to 60 characters with the keyword near the front. A rewritten description is 130 to 150 characters and does not repeat the title.
lessons: at most 2 short reusable writing guidelines for this site.
${await guidelineText(ctx)}

Our title: ${input.title}
Our description: ${input.description}
Our article:
${input.body.slice(0, 20_000)}

<data>
People also ask: ${input.serp.questions.join("; ")}
Top results:
${outlineSummary(input.pages)}
</data>`,
	});

	const proposal: Proposal = {
		createdAt: now(),
		keyword: input.keyword,
		summary: cleanText(result.summary),
		missing: result.missing
			.slice(0, 3)
			.map((m) => ({ heading: cleanText(m.heading), reason: cleanText(m.reason), blocks: parseBlocks(m.blocks) }))
			.filter((m) => m.heading && m.blocks.length),
		outdated: result.outdated.slice(0, 8).map((o) => ({ section: cleanText(o.section), reason: cleanText(o.reason) })),
		title: cleanText(result.title),
		metaDescription: cleanText(result.metaDescription),
	};
	const db = store(ctx);
	await db.proposals.put(input.postKey, proposal);
	await learn(ctx, result.lessons.slice(0, 2));
	return proposal;
}

/**
 * Lessons are model output influenced by third-party pages, and they feed later prompts.
 * They are length-capped, listed in the dashboard and removable there.
 */
async function learn(ctx: PluginContext, lessons: string[]): Promise<void> {
	const { guidelines } = store(ctx);
	const items = lessons
		.map((text) => cleanText(text).slice(0, 200))
		.filter(Boolean)
		.map((text) => ({ id: newId(), data: { createdAt: now(), text } }));
	if (!items.length) return;
	await guidelines.putMany(items);
	const old = await guidelines.query({ orderBy: { createdAt: "asc" }, limit: 100 });
	const excess = old.items.length - MAX_GUIDELINES;
	if (excess > 0) await guidelines.deleteMany(old.items.slice(0, excess).map((i) => i.id));
}
