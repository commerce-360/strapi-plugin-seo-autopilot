/** Internal links, images and keyword placement, read from either body format. Pure. */
import type { LinkIdea, LinkNode } from "../types";
import { bodyToText } from "./blocks";
import { pagePath } from "./format";

interface PtBlock {
	_type?: string;
	alt?: string;
	markDefs?: { _type?: string; _key?: string; href?: string; url?: string }[];
	children?: { text?: string; marks?: string[] }[];
}

const MD_LINK = /(!?)\[([^\]]*)\]\(\s*([^)\s]+)[^)]*\)/g;

export function bodyLinks(body: unknown): string[] {
	if (typeof body === "string") {
		return [
			...[...body.matchAll(MD_LINK)].filter((m) => !m[1]).map((m) => m[3]!),
			...[...body.matchAll(/<a\s[^>]*href=["']([^"']+)["']/gi)].map((m) => m[1]!),
		];
	}
	if (!Array.isArray(body)) return [];
	return (body as PtBlock[]).flatMap((block) =>
		(block.markDefs ?? []).map((def) => def.href ?? def.url ?? "").filter(Boolean),
	);
}

/** Every link with the text it is on. */
export function bodyAnchors(body: unknown): { text: string; href: string }[] {
	if (typeof body === "string") {
		return [
			...[...body.matchAll(MD_LINK)].filter((m) => !m[1]).map((m) => ({ text: m[2]!, href: m[3]! })),
			...[...body.matchAll(/<a\s[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)].map((m) => ({
				text: m[2]!.replace(/<[^>]*>/g, ""),
				href: m[1]!,
			})),
		];
	}
	if (!Array.isArray(body)) return [];
	return (body as PtBlock[]).flatMap((block) =>
		(block.markDefs ?? []).flatMap((def) => {
			const href = def.href ?? def.url ?? "";
			if (!href || !def._key) return [];
			const text = (block.children ?? []).filter((c) => c.marks?.includes(def._key!)).map((c) => c.text ?? "").join("");
			return [{ text, href }];
		}),
	);
}

const GENERIC = new Set(
	["click here", "here", "read more", "more", "this", "link", "this link", "this page", "this post", "this article", "learn more", "see more", "see here", "website"],
);

/** Anchor text that says nothing about the page it points to. */
export const isGenericAnchor = (text: string) =>
	GENERIC.has(text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, "").replace(/\s+/g, " ").trim());

/** Words padded with spaces, so a phrase only matches whole words. */
const words = (text: string) => ` ${text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(" ")} `;

/**
 * Pages whose text contains another page's top search query but do not link to it. Single words
 * are too common to be a useful match.
 */
export function linkIdeas(
	pages: { path: string; text: string; out: string[] }[],
	targets: { path: string; query: string }[],
	limit = 100,
): LinkIdea[] {
	const wanted = targets
		.map((t) => ({ ...t, phrase: words(t.query) }))
		.filter((t) => t.phrase.trim().includes(" "));
	const found: LinkIdea[] = [];
	for (const page of pages) {
		const text = words(page.text);
		for (const target of wanted) {
			if (found.length >= limit) return found;
			if (target.path === page.path || page.out.includes(target.path) || !text.includes(target.phrase)) continue;
			found.push({ from: page.path, to: target.path, query: target.query });
		}
	}
	return found;
}

export function imagesWithoutAlt(body: unknown): number {
	if (typeof body === "string") {
		const markdown = [...body.matchAll(MD_LINK)].filter((m) => m[1] && !m[2]!.trim()).length;
		const html = [...body.matchAll(/<img\s[^>]*>/gi)].filter((m) => !/\salt=["'][^"']+["']/i.test(m[0])).length;
		return markdown + html;
	}
	if (!Array.isArray(body)) return 0;
	return (body as PtBlock[]).filter((block) => block._type === "image" && !block.alt?.trim()).length;
}

/** The path of a link that stays on our site, or null. */
export function internalPath(href: string, domain: string): string | null {
	if (/^(mailto:|tel:|#)/i.test(href)) return null;
	if (href.startsWith("/") && !href.startsWith("//")) return pagePath(href);
	try {
		const url = new URL(href);
		return domain && url.hostname.replace(/^www\./, "") === domain ? pagePath(href) : null;
	} catch {
		return null;
	}
}

export function firstParagraph(body: unknown): string {
	return (
		bodyToText(body)
			.split(/\n+/)
			.find((line) => line.trim() && !/^(#{1,6}\s|[-*>|!]|\d+\.\s)/.test(line.trim())) ?? ""
	);
}

const STOP = new Set(
	"a an and are as at be best by can do for from how in into is it of on or our than that the this to vs what when where which why with you your".split(" "),
);

export const terms = (text: string) =>
	text
		.toLowerCase()
		.split(/[^\p{L}\p{N}]+/u)
		.filter((word) => word.length > 1 && !STOP.has(word));

/** Loose stem so "emails" matches "email". */
const stem = (word: string) => word.replace(/(ies)$/, "y").replace(/([^s])s$/, "$1");

/** Whether every significant word of the keyword appears in the text. */
export function mentions(text: string, keyword: string): boolean {
	const words = new Set(terms(text).map(stem));
	const wanted = terms(keyword).map(stem);
	return !wanted.length || wanted.every((word) => words.has(word));
}

/** Pages no other audited page links to. The home page is never an orphan. */
export function orphans(nodes: LinkNode[]): Set<string> {
	const linked = new Set(nodes.flatMap((node) => node.out.filter((path) => path !== node.path)));
	return new Set(nodes.filter((n) => n.path !== "/" && !linked.has(n.path)).map((n) => n.path));
}

/** Share of competitor subtopics our article covers: a heading counts when most of its words appear. */
export function coverage(body: string, headings: string[]) {
	const words = new Set(terms(body).map(stem));
	const seen = new Set<string>();
	const topics = headings.flatMap((heading) => {
		const wanted = [...new Set(terms(heading).map(stem))];
		const id = [...wanted].sort().join(" ");
		if (!wanted.length || seen.has(id)) return [];
		seen.add(id);
		return [{ heading, covered: wanted.filter((w) => words.has(w)).length / wanted.length >= 0.6 }];
	});
	const covered = topics.filter((t) => t.covered).length;
	return {
		score: topics.length ? Math.round((covered / topics.length) * 100) : null,
		missing: topics.filter((t) => !t.covered).map((t) => t.heading),
	};
}
