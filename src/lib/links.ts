/** Internal links, images and keyword placement, read from either body format. Pure. */
import type { LinkNode } from "../types";
import { bodyToText } from "./blocks";
import { pagePath } from "./format";

interface PtBlock {
	_type?: string;
	alt?: string;
	markDefs?: { _type?: string; href?: string; url?: string }[];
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
