import { bodyToText } from "../lib/blocks";
import { bodyLinks, coverage, firstParagraph, imagesWithoutAlt, internalPath, terms } from "../lib/links";
import { onPageChecks, type Inspected } from "../services/health";
import type { ChecklistEvidence } from "./post-checklist-evidence-types";
import type { PostChecklistRow, PostChecklistSection } from "./post-checklist-types";

const check = (label: string, detail: string, ok: boolean): PostChecklistRow =>
	({ label, detail, status: ok ? "pass" : "warning" });

const note = (label: string, detail: string): PostChecklistRow => ({ label, detail, status: "info" });

const wordCount = (text: string) => text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;

function paragraphs(text: string): string[] {
	return text.replace(/^\s*(```|~~~)[\s\S]*?^\s*\1[^\n]*$/gm, "")
		.split(/\n\s*\n/)
		.map((part) => part.trim())
		.filter((part) => part && !/^(#{1,6}\s|[-*>|!]|\d+\.\s)/.test(part));
}

function mediaRows(body: unknown, imageBytes: number | undefined): PostChecklistRow[] {
	const missingAlt = imagesWithoutAlt(body);
	const hasImages = typeof body === "string"
		? /!\[[^\]\n]*\]\(|<img\b/i.test(body)
		: Array.isArray(body) && body.some((block) => block?._type === "image");
	return [
		hasImages ? check("Image alt text", missingAlt ? `${missingAlt} body images need alt text` : "Present on body images", !missingAlt)
			: note("Image alt text", "No body images detected"),
		note("Alt text wording", "Describe what each meaningful image shows"),
		note("Image filenames", "Use descriptive names for original image files"),
		imageBytes !== undefined
			? note("Image compression", `${Math.round(imageBytes / 1024).toLocaleString("en-US")} KiB of images in last crawl`)
			: note("Image compression", "Check file sizes and output formats on the live page"),
	];
}

export function checklistSections(post: Inspected, domain: string, evidence: ChecklistEvidence): PostChecklistSection[] {
	const { item: { entry, path }, keyword } = post;
	const audit = onPageChecks([post], domain, null);
	const info = audit.info[0]!;
	const issues = new Set(audit.found.map((issue) => issue.type));
	const row = (label: string, detail: string, ...failures: string[]) =>
		check(label, detail, !failures.some((issue) => issues.has(issue)));
	const body = entry.data.content;
	const text = bodyToText(body);
	const h1Count = evidence.crawled?.h1Count;
	const bodyH1s = info.headings.filter((heading) => heading.level === 1).length;
	const subheadings = info.headings.filter((heading) => heading.level >= 2);
	const skippedLevels = subheadings.some(({ level }, i) => level > (subheadings[i - 1]?.level ?? 1) + 1);
	const leadWords = wordCount(firstParagraph(body));
	const longParagraphs = paragraphs(text).filter((part) => wordCount(part) > 100).length;
	const slug = entry.slug ?? "";
	const slugWords = terms(slug);
	const descriptiveSlug = slugWords.some((word) => /\p{L}/u.test(word)) && !/^\d+$|^[0-9a-f]{16,}$/i.test(slug);
	const headingCoverage = coverage(text, evidence.competitors?.pages?.flatMap((page) =>
		page.headings.filter((heading) => heading.level > 1).map((heading) => heading.text)) ?? []);
	const incoming = evidence.crawled?.inboundLinks ?? (evidence.links?.some((source) => source.path === path)
		? evidence.links.filter((source) => source.path !== path && source.out.includes(path)).length : undefined);
	const external = new Set(bodyLinks(body).filter((url) => /^(https?:)?\/\//i.test(url) && !internalPath(url.startsWith("//") ? `https:${url}` : url, domain)));
	const record = evidence.keywordRecord;

	return [
		{ title: "URL and search preview", rows: [
			slug ? row("URL length", `${slug.length} chars (aim under 76)`, "slug_long")
				: note("URL length", "Add a slug to measure its length"),
			check("Descriptive slug", descriptiveSlug ? slug : "Use words that describe the post", descriptiveSlug),
			row("Search title", `${info.seoTitle.length} chars (aim 1–60)`, "title_missing", "title_long"),
			row("Search description", `${info.description.length} chars (aim 50–160)`, "description_missing", "description_length"),
			note("Search preview copy", "Check that the description adds context to the title"),
			keyword ? row("Topic in search title", keyword, "keyword_title") : note("Target keyword", "No keyword tracked for this post"),
		] },
		{ title: "Content and readability", rows: [
			bodyH1s > 0 ? check("Main heading", `${bodyH1s} H1 in the body. Check for a separate page title.`, false)
				: h1Count !== undefined ? check("Main heading", `${h1Count} H1 in the last crawl`, h1Count === 1)
				: note("Main heading", "Verify the published title is the only H1"),
			row("Section headings", issues.has("no_subheadings") ? "Add an H2–H4" : "Uses H2–H4", "no_subheadings"),
			subheadings.length ? check("Heading hierarchy", skippedLevels ? "A heading skips a level" : "Heading levels are sequential", !skippedLevels)
				: note("Heading hierarchy", "Add subheadings to check their order"),
			note("Heading wording", "Make headings understandable when read on their own"),
			leadWords ? note("Opening paragraph", `${leadWords} words. Check that it answers the reader quickly.`)
				: check("Opening paragraph", "Add a direct answer near the top", false),
			...(keyword ? [row("Topic in opening paragraph", keyword, "keyword_intro")] : []),
			note("Search intent", "Compare the draft's purpose and format with current results"),
			headingCoverage.score === null ? note("Topic coverage", "Run the competitor diff to compare subtopics")
				: note("Topic coverage", `${headingCoverage.score}% overlap with cached competitor headings`),
			row("Article length", `${info.words} words (site target 300+)`, "thin_content"),
			longParagraphs ? check("Paragraph length", `${longParagraphs} paragraphs exceed 100 words`, false)
				: note("Readability", "Review sentence length and plain language for your audience"),
			note("Original contribution", "Add examples, first-hand evidence, or data readers can use"),
			note("Author experience", "Check the byline and make relevant experience clear"),
		] },
		{ title: "AI search and snippets", rows: [
			note("Answer structure", "Use direct answers and lists or tables where helpful"),
			note("Claims and evidence", "Verify key claims against current, credible sources"),
			record?.citedIn?.includes("ai_overview") ? note("AI Overview", "This post was cited in the last keyword refresh")
				: note("AI Overview", "Use clear answers and evidence that can be cited"),
			record?.citedIn?.includes("featured_snippet") ? note("Featured snippet", "This post held the snippet in the last refresh")
				: note("Featured snippet", record?.features?.includes("featured_snippet")
					? "A snippet was present. Match its answer format when useful."
					: "Check if the query has a snippet and how it answers"),
		] },
		{ title: "Links and citations", rows: [
			row("Links to your pages", `${info.internalLinks} other pages linked`, "no_internal_links"),
			info.internalLinks ? row("Internal link text", issues.has("generic_anchor") ? "Replace generic link labels" : "No generic internal anchors found", "generic_anchor")
				: note("Internal link text", "Describe the destination when adding links"),
			incoming !== undefined ? check("Links to this post", `${incoming} in the last audit`, incoming > 0)
				: note("Links to this post", "Look for related published pages that can link here"),
			note("External citations", external.size ? `${external.size} external links. Review relevance and authority.`
				: "Link to useful or primary sources where relevant"),
		] },
		{ title: "Images", rows: mediaRows(body, evidence.crawled?.imageBytes) },
	];
}
