/** Counts over stored mentions, shared by the Comments page. Pure. */
import type { MentionRow } from "../views";

const STOP = new Set(
	"a about after all also an and any are as at be been but by can could did do does for from get got had has have how i if in into is it its just like more most my no not of on one or our out so some than that the their them then there these they this to too up us use used using was we were what when which who why will with would you your yours really very much even still want need good great well make made way time work works".split(" "),
);

/** The words people use most around the brand, with their counts. */
export function topWords(texts: string[], exclude: string[], count = 6): { word: string; count: number }[] {
	const skip = new Set(exclude.flatMap((t) => t.toLowerCase().split(/\s+/)));
	const counts = new Map<string, number>();
	for (const text of texts) {
		const seen = new Set<string>();
		for (const word of text.toLowerCase().match(/[\p{L}][\p{L}\p{N}'-]{2,}/gu) ?? []) {
			if (STOP.has(word) || skip.has(word) || seen.has(word)) continue;
			seen.add(word);
			counts.set(word, (counts.get(word) ?? 0) + 1);
		}
	}
	return [...counts].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]).slice(0, count).map(([word, n]) => ({ word, count: n }));
}

/** Mentions that weigh the brand against another product. */
export const isComparison = (m: Pick<MentionRow, "snippet" | "title">) =>
	/\b(vs\.?|versus|alternative to|alternatives to|instead of|compared (to|with)|better than|switch(ed)? (from|to))\b/i.test(`${m.title} ${m.snippet}`);

export const sentimentLabel = (s: MentionRow["sentiment"]) => s[0]!.toUpperCase() + s.slice(1);

/** "3 hours ago", from an ISO date. */
export function ago(iso: string, now = Date.now()): string {
	const time = Date.parse(iso);
	if (!time) return "—";
	const minutes = Math.max(0, Math.round((now - time) / 60_000));
	if (minutes < 60) return `${minutes} min ago`;
	if (minutes < 1_440) return `${Math.round(minutes / 60)} hours ago`;
	if (minutes < 43_200) return `${Math.round(minutes / 1_440)} days ago`;
	return iso.slice(0, 10);
}
