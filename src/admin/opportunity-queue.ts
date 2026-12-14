import type { Opportunity } from "../lib/rules";

/** Queue a draft for a new keyword or a refresh for an existing post. */
export const queueItems = (items: Opportunity[]) =>
	items.flatMap((item) => {
		const action = item.actions.find((a) => a.type === "writer");
		if (action?.type !== "writer") return [];
		return [{ keyword: action.keyword, cluster: action.cluster ?? [], postKey: action.refresh ?? "" }];
	});

/** Grouped opportunity metrics describe the row, so only single-keyword rows carry metrics into lists. */
export function saveableKeywords(items: Opportunity[]) {
	const keywords = new Map<string, { keyword: string; volume?: number | null; difficulty?: number | null; intent?: string | null }>();
	for (const item of items) {
		for (const keyword of item.keywords) {
			const key = keyword.toLowerCase();
			if (item.keywords.length === 1) {
				keywords.set(key, { keyword, volume: item.metrics.searches, difficulty: item.metrics.difficulty, intent: item.metrics.intent });
			} else if (!keywords.has(key)) {
				keywords.set(key, { keyword });
			}
		}
	}
	return [...keywords.values()];
}
