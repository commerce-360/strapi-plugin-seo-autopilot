/** Conversion between the model's block format, Portable Text and Markdown. */
import type { DraftBlock, PageOutline } from "../types";
import { imageMarker } from "./draft-image-markers";

export type BodyFormat = "portableText" | "text";

const MAX_TEXT = 4000;

/** Strip HTML so model or competitor text can never reach a Markdown renderer as markup. */
export function cleanText(value: unknown): string {
	if (typeof value !== "string") return "";
	return value
		.replace(/<[^>]*>/g, "")
		.replace(/[<>]/g, "")
		.replace(/\]\(\s*(?:javascript|data|vbscript):[^)]*\)/gi, "]")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, MAX_TEXT);
}

/** Accept only well-formed blocks; anything else from the model is dropped. */
export function parseBlocks(input: unknown): DraftBlock[] {
	if (!Array.isArray(input)) return [];
	const blocks: DraftBlock[] = [];
	for (const raw of input) {
		if (typeof raw !== "object" || raw === null) continue;
		const item = raw as Record<string, unknown>;
		const text = cleanText(item.text);
		if (item.type === "heading" && text) blocks.push({ type: "heading", level: item.level === 3 ? 3 : 2, text });
		else if (item.type === "paragraph" && text) blocks.push({ type: "paragraph", text });
		else if (item.type === "callout" && text) blocks.push({ type: "callout", text });
		else if (item.type === "list" && Array.isArray(item.items)) {
			const items = item.items.map(cleanText).filter(Boolean);
			if (items.length) blocks.push({ type: "list", ordered: item.ordered === true, items });
		}
	}
	return blocks;
}

const key = () => crypto.randomUUID().replace(/-/g, "").slice(0, 12);

const LINK = /\[([^\]]+)\]\(\s*([^)\s]+)\s*\)/g;

/** Keep Markdown links only to addresses we offered the model; others become their anchor text. */
export function restrictLinks(blocks: DraftBlock[], allowed: Iterable<string>): DraftBlock[] {
	const set = new Set(allowed);
	const clean = (text: string) => text.replace(LINK, (match, anchor: string, url: string) => (set.has(url) ? match : anchor));
	return blocks.map((block) =>
		block.type === "list" ? { ...block, items: block.items.map(clean) } : { ...block, text: clean(block.text) },
	);
}

function ptBlock(text: string, style: string, extra: Record<string, unknown> = {}) {
	const markDefs: Record<string, unknown>[] = [];
	const children: Record<string, unknown>[] = [];
	const span = (value: string, marks: string[] = []) => {
		if (value) children.push({ _type: "span", _key: key(), text: value, marks });
	};
	let end = 0;
	for (const match of text.matchAll(LINK)) {
		span(text.slice(end, match.index));
		const mark = { _type: "link", _key: key(), href: match[2]! };
		markDefs.push(mark);
		span(match[1]!, [mark._key]);
		end = match.index + match[0].length;
	}
	span(text.slice(end));
	if (!children.length) children.push({ _type: "span", _key: key(), text: "", marks: [] });
	return { _type: "block", _key: key(), style, markDefs, children, ...extra };
}

interface Span {
	_type?: string;
	_key?: string;
	text?: string;
	marks?: string[];
}

/**
 * Turn the first unlinked occurrence of `anchor` into a link. Returns null when the text is not found
 * in a single span (or line) that is free of links. Headings are left alone.
 */
export function insertLink(body: unknown, anchor: string, href: string): unknown {
	if (!anchor) return null;
	if (typeof body === "string") {
		const lines = body.split("\n");
		for (const [i, line] of lines.entries()) {
			if (/^\s*(#|```)/.test(line)) continue;
			// Blank out existing links so the anchor is never matched inside one.
			const masked = line.replace(/!?\[[^\]]*\]\([^)]*\)/g, (m) => " ".repeat(m.length));
			const at = masked.indexOf(anchor);
			if (at < 0) continue;
			lines[i] = `${line.slice(0, at)}[${anchor}](${href})${line.slice(at + anchor.length)}`;
			return lines.join("\n");
		}
		return null;
	}
	if (!Array.isArray(body)) return null;
	const blocks = body as { _type?: string; style?: string; markDefs?: { _key?: string; _type?: string }[]; children?: Span[] }[];
	for (const [i, block] of blocks.entries()) {
		if (block._type !== "block" || /^h\d$/.test(block.style ?? "")) continue;
		const links = new Set((block.markDefs ?? []).filter((d) => d._type === "link").map((d) => d._key));
		for (const [j, child] of (block.children ?? []).entries()) {
			const text = child.text ?? "";
			const at = text.indexOf(anchor);
			if (child._type !== "span" || at < 0 || child.marks?.some((m) => links.has(m))) continue;
			const mark = { _type: "link", _key: key(), href };
			const parts = [
				{ ...child, text: text.slice(0, at) },
				{ ...child, _key: key(), text: anchor, marks: [...(child.marks ?? []), mark._key] },
				{ ...child, _key: key(), text: text.slice(at + anchor.length) },
			].filter((part) => part.text);
			const children = [...block.children!.slice(0, j), ...parts, ...block.children!.slice(j + 1)];
			return blocks.with(i, { ...block, markDefs: [...(block.markDefs ?? []), mark], children });
		}
	}
	return null;
}

export function toPortableText(blocks: DraftBlock[]): Record<string, unknown>[] {
	return blocks.flatMap((block) => {
		switch (block.type) {
			case "heading":
				return [ptBlock(block.text, `h${block.level}`)];
			case "paragraph":
				return [ptBlock(block.text, "normal")];
			case "image-placeholder":
				return [ptBlock(imageMarker(block), "normal")];
			// EmDash has no built-in callout type; a blockquote loads in every editor.
			case "callout":
				return [ptBlock(block.text, "blockquote")];
			case "list":
				return block.items.map((item) =>
					ptBlock(item, "normal", { listItem: block.ordered ? "number" : "bullet", level: 1 }),
				);
		}
	});
}

export function toMarkdown(blocks: DraftBlock[]): string {
	return blocks
		.map((block) => {
			switch (block.type) {
				case "heading":
					return `${"#".repeat(block.level)} ${block.text}`;
				case "paragraph":
					return block.text;
			case "image-placeholder":
				return imageMarker(block);
				case "callout":
					return `> **Note:** ${block.text}`;
				case "list":
					return block.items.map((item, i) => `${block.ordered ? `${i + 1}.` : "-"} ${item}`).join("\n");
			}
		})
		.join("\n\n");
}

/** Readable text with Markdown-style headings, from either body format. */
export function bodyToText(value: unknown): string {
	if (typeof value === "string") return value;
	if (!Array.isArray(value)) return "";
	return value
		.map((raw) => {
			const block = raw as { style?: string; listItem?: string; children?: { text?: string }[] };
			const text = (block.children ?? []).map((child) => child.text ?? "").join("");
			const heading = /^h([1-6])$/.exec(block.style ?? "");
			if (heading) return `${"#".repeat(Number(heading[1]))} ${text}`;
			return block.listItem ? `- ${text}` : text;
		})
		.filter(Boolean)
		.join("\n\n");
}

const normalizeHeading = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export function hasHeading(body: unknown, heading: string): boolean {
	const wanted = normalizeHeading(heading);
	return bodyToText(body)
		.split("\n")
		.some((line) => /^#{1,6}\s/.test(line) && normalizeHeading(line) === wanted);
}

/** Append sections without touching existing content. Markdown keeps a trailing FAQ section last. */
export function appendBlocks(body: unknown, blocks: DraftBlock[], format: BodyFormat): unknown {
	if (format === "portableText") {
		return [...(Array.isArray(body) ? body : []), ...toPortableText(blocks)];
	}
	const current = typeof body === "string" ? body.trimEnd() : "";
	const addition = toMarkdown(blocks);
	const faq = current.search(/^## FAQ\s*$/m);
	if (faq > 0) return `${current.slice(0, faq).trimEnd()}\n\n${addition}\n\n${current.slice(faq)}`;
	return current ? `${current}\n\n${addition}` : addition;
}

export function outlineSummary(pages: PageOutline[]): string {
	return pages
		.map(
			(page) =>
				`URL: ${page.url}\nTitle: ${page.title}\nWords: ${page.wordCount ?? "unknown"}\n${page.headings
					.slice(0, 40)
					.map((h) => `H${h.level} ${h.text}`)
					.join("\n")}`,
		)
		.join("\n\n");
}

export function slugify(text: string): string {
	return text
		.normalize("NFKD")
		.replace(/[̀-ͯ]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 80);
}
