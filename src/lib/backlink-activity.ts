import type { Backlinks } from "../types";

export const BACKLINK_SECTIONS: Record<string, string> = {
	summary: "Summary",
	domains: "Referring domains",
	links: "Backlinks",
	recent: "Recent backlinks",
	broken: "Broken backlinks",
	anchors: "Anchors",
	monthly: "New and lost",
	intersect: "Link intersect",
};

export function backlinkActivity(data: Pick<Backlinks, "updatedAt" | "unavailable"> | null) {
	if (!data) return [];
	return Object.entries(data.unavailable).map(([id, message]) => ({
		id,
		at: data.updatedAt,
		section: BACKLINK_SECTIONS[id] ?? id,
		message,
	}));
}
