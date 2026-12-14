import type { ArticleFormat, ContentQueue } from "../types";

export const ARTICLE_FORMATS = {
	article: "Article",
	"how-to": "How-to guide",
	comparison: "Comparison",
	list: "List",
} satisfies Record<ArticleFormat, string>;

export function writingFormats(value: unknown, fallback: ArticleFormat = "article"): ArticleFormat[] {
	const supplied = Array.isArray(value) ? value : [];
	const formats = [...new Set(supplied.filter((format): format is ArticleFormat =>
		typeof format === "string" && Object.hasOwn(ARTICLE_FORMATS, format)))];
	return formats.length ? formats : [fallback];
}

export function currentWritingFormat(queue: Pick<ContentQueue, "format" | "formats" | "formatCursor">): ArticleFormat {
	const formats = writingFormats(queue.formats, queue.format);
	return formats[(queue.formatCursor ?? 0) % formats.length] ?? formats[0]!;
}
