/** One ranked list of what to do next, merged from every data source. */
import type { PluginContext } from "emdash";
import { ISSUE_LABELS, isLowCtr, isStriking, number, pagePath, percent, position } from "../lib/format";
import { queryAll, store } from "../lib/store";
import type { Competitor, Issue, PageSnapshot, QuerySnapshot, TrackedPost } from "../types";
import { listCompetitors } from "./insights";

export type ActionKind = "error" | "not_indexed" | "decay" | "low_ctr" | "cannibalization" | "striking" | "gap";

export interface NextAction {
	key: string;
	kind: ActionKind;
	subject: string;
	detail: string;
	button: string;
	/** Either an action to run, or a place to go. */
	run?: { id: string; value: string };
	entry?: { collection: string; id: string };
	/** An admin page of this plugin. */
	page?: string;
	url?: string;
	rank: number;
}

const BASE: Record<ActionKind, number> = {
	error: 90,
	not_indexed: 85,
	decay: 80,
	low_ctr: 70,
	striking: 60,
	cannibalization: 50,
	gap: 40,
};

/** Up to 9 points for size, so bigger opportunities lead within a kind. */
const weight = (n: number) => Math.min(9, Math.log10(1 + n) * 3);

export interface ActionData {
	pages: PageSnapshot[];
	queries: QuerySnapshot[];
	posts: { id: string; data: TrackedPost }[];
	issues: Issue[];
	competitors: Competitor[];
}

export function nextActions({ pages, queries, posts, issues, competitors }: ActionData, limit = 15): NextAction[] {
	const byPath = new Map(posts.map((post) => [pagePath(post.data.url), post]));
	const list: NextAction[] = [];
	const add = (kind: ActionKind, subject: string, detail: string, size: number, rest: Omit<NextAction, "key" | "kind" | "subject" | "detail" | "rank">) =>
		list.push({ key: `${kind}:${subject}:${list.length}`, kind, subject, detail, rank: BASE[kind] + weight(size), ...rest });
	const title = (path: string) => byPath.get(path)?.data.title ?? path;
	/** A refresh audit needs a post of ours with a keyword; other pages are only opened. */
	const refresh = (path: string, url: string) => {
		const post = byPath.get(path);
		return post?.data.keyword
			? { button: "Refresh audit", run: { id: "audit", value: post.id } }
			: { button: "Open", url };
	};

	for (const page of pages) {
		if (page.status === "Decaying") {
			add("decay", title(page.path), `Clicks ${page.change}% (${number(page.prevClicks)} → ${number(page.clicks)})`, page.prevClicks, refresh(page.path, page.url));
		} else if (isLowCtr(page)) {
			const post = byPath.get(page.path);
			add(
				"low_ctr",
				title(page.path),
				`CTR ${percent(page.ctr)} at position ${position(page.position)}, ${number(page.impressions)} impressions`,
				page.impressions,
				post ? { button: "Rewrite title", entry: { collection: post.data.collection, id: post.data.entryId } } : { button: "Open", url: page.url },
			);
		} else if (isStriking(page)) {
			add("striking", title(page.path), `Position ${position(page.position)}, ${number(page.impressions)} impressions`, page.impressions, refresh(page.path, page.url));
		}
	}
	for (const query of queries) {
		if (!query.competing.length) continue;
		add("cannibalization", query.query, `Split between ${[query.bestPath, ...query.competing].join(", ")}`, query.impressions, {
			button: "Review",
			page: "performance",
		});
	}
	for (const { id, data } of posts) {
		if (!data.index || data.index.indexed) continue;
		add("not_indexed", data.title, data.index.coverage, byPath.size, { button: "Inspect", run: { id: "inspect", value: id } });
	}
	for (const issue of issues) {
		if (issue.severity !== "error") continue;
		add(
			"error",
			issue.title,
			`${ISSUE_LABELS[issue.type] ?? issue.type}${issue.detail ? `: ${issue.detail}` : ""}`,
			0,
			issue.collection && issue.entryId
				? { button: "Open", entry: { collection: issue.collection, id: issue.entryId } }
				: { button: "Open", url: issue.url },
		);
	}
	for (const competitor of competitors) {
		competitor.gap.forEach((keyword, index) => {
			add("gap", keyword.keyword, `${competitor.domain} ranks, you do not · ${number(keyword.volume ?? 0)} searches`, keyword.volume ?? 0, {
				button: "Write",
				run: { id: "write_gap", value: `${competitor.domain}|${index}` },
			});
		});
	}

	// No more than a third from one kind, so a long list of one problem does not hide the others.
	const taken: Partial<Record<ActionKind, number>> = {};
	const cap = Math.max(3, Math.ceil(limit / 3));
	return list
		.sort((a, b) => b.rank - a.rank)
		.filter((action) => (taken[action.kind] = (taken[action.kind] ?? 0) + 1) <= cap)
		.slice(0, limit);
}

export async function loadActionData(ctx: PluginContext): Promise<ActionData> {
	const db = store(ctx);
	const [pages, queries, posts, issues, competitors] = await Promise.all([
		queryAll(db.pages),
		queryAll(db.queries),
		queryAll(db.tracked),
		queryAll(db.issues),
		listCompetitors(ctx),
	]);
	return {
		pages: pages.map((r) => r.data),
		queries: queries.map((r) => r.data),
		posts,
		issues: issues.map((r) => r.data),
		competitors,
	};
}
