import type { PluginContext } from "emdash";
import { hashId } from "../lib/store";
import { currentWritingFormat } from "../lib/writing-formats";
import { enqueue } from "./jobs";
import { readQueue } from "./queue";

/** Keyword launches reuse the same job across repeated clicks or request retries. */
export async function startKeywordDraft(ctx: PluginContext, keyword: string, related: string[]): Promise<string> {
	const queue = await readQueue(ctx);
	const normalized = keyword.toLowerCase().replace(/\s+/g, " ");
	const terms = [...new Set(related.filter((term) => term && term.toLowerCase() !== normalized))];
	return enqueue(ctx, {
		kind: "draft",
		keyword,
		format: currentWritingFormat(queue),
		imagePrompts: true,
		sections: queue.sections,
		cluster: terms.map((term) => ({ keyword: term, volume: null, difficulty: null, intent: null })),
	}, `keyword-${hashId(normalized)}`);
}
