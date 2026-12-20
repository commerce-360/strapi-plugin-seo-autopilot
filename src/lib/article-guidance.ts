/** Writing rules for briefs, drafts and refresh proposals. Plain instructions, no tool names. */

export const BRIEF_RULES = `Only plan headings, subtopics and questions this website can credibly cover from its own products, services and published pages. Drop competitor sections about offerings this site does not have.
Classify search intent as informational, commercial, transactional or navigational, and match the format the current results reward.
Name one specific unique angle: first-hand evidence, a worked example, original synthesis, or a comparison this site can actually make. "More detail" is not a unique angle.
seoTitle: 50 to 60 characters, primary keyword near the front. metaDescription: 130 to 150 characters, active voice, adds a specific detail the title does not already say, no quotation marks.
Put the primary keyword in the title, the H1, the slug, the meta description and the first 100 words. Do not put it in every heading.
The first section opens with a 40 to 60 word direct answer. Later sections cover the gaps and depth the ranking pages miss. The last section is an FAQ only when people-also-ask or buyer questions exist; otherwise end with a practical next step.
For each section, say which related term belongs in the heading and whether the body should use the primary keyword or a variation.
Suggest internal links with descriptive anchors, never "click here" or "read more".`;

export const SECTION_RULES = `Write for a reader who wants the answer, not for a word-count target. Open each section with the answer in the first sentences.
Keep paragraphs to 2 to 4 sentences. Use a list for steps, criteria or mistakes. Make key sentences specific enough to quote: names, steps, constraints, outcomes.
Use the primary keyword naturally in the first 100 words of the article. After that, prefer variations. Do not repeat the exact phrase in every heading.
Do not invent statistics, quotes, prices, dates or product facts. Link a source page when a claim comes from one. When a claim needs a source you do not have, end the sentence with "[source needed]".
Prefer first-party excerpts over competitor wording. Do not copy competitor sentences.
Avoid filler such as "in today's world", "it's important to note", "delve", "landscape", "unlock", "leverage" and "game-changer".
Internal links use descriptive anchors and only the URLs given.`;

export const REFRESH_RULES = `Keep sections that already answer the query well. Propose additions only for missing subtopics, thin coverage, a weak opening, or facts that look outdated.
Do not recommend a full rewrite when targeted additions will do. The first missing section, if the opening is weak, should supply a direct answer.
Judge whether the page matches the intent and format of the current results. Note a mismatch in the summary.
Do not invent facts. Mark unsupported claims with "[source needed]".`;

export function formatGuidance(format: string | undefined): string {
	switch (format) {
		case "how-to":
			return "This is a how-to: numbered steps, prerequisites first, one action per step, and a short check that the step worked.";
		case "comparison":
			return "This is a comparison: same criteria for each option, a fair recommendation per use case, and no invented prices or specs.";
		case "list":
			return "This is a list article: one section or item per entry, each with who it is for and a concrete reason.";
		default:
			return "This is an informative article: define the topic, then cover the subtopics a reader needs to act.";
	}
}

export function isFaqHeading(heading: string): boolean {
	return /\b(faq|faqs|frequently asked|questions)\b/i.test(heading);
}
