/**
 * Answer-engine readiness of a page, from its own text. Fixed rules, no model: every point can be
 * traced to a check, and the checks are listed beside the score.
 */
import type { AeoCheck } from "../types";

const QUESTION = /^(who|what|why|how|when|where|which|can|could|does|do|is|are|should|will|vs)\b/i;

export interface AeoInput {
	/** Body as readable text with Markdown-style headings. */
	text: string;
	description: string;
}

export function headingsOf(text: string): { level: number; text: string }[] {
	return [...text.matchAll(/^(#{1,6})\s+(.+)$/gm)].map((m) => ({ level: m[1]!.length, text: m[2]!.trim() }));
}

const wordCount = (text: string) => text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

/** The first paragraph that is prose: not a heading, list item or table row. */
function intro(text: string): string {
	return text.split(/\n{2,}/).map((p) => p.trim()).find((p) => p && !/^(#|-|\*|\d+\.|\|)/.test(p)) ?? "";
}

export function aeoChecks({ text, description }: AeoInput): { score: number; checks: AeoCheck[] } {
	const headings = headingsOf(text).filter((h) => h.level >= 2);
	const questions = headings.filter((h) => h.text.endsWith("?") || QUESTION.test(h.text));
	const lead = wordCount(intro(text));
	const words = wordCount(text);
	const list = /^\s*(-|\*|\d+\.)\s+\S/m.test(text) || /^\|.+\|$/m.test(text);
	const check = (id: string, label: string, ok: boolean, weight: number, tip: string): AeoCheck => ({ id, label, ok, weight, tip });
	const checks = [
		check("questions", "Question headings", questions.length >= 2, 20, "Phrase at least two subheadings as the questions people ask, such as “How does it work?”."),
		check("faq", "FAQ section", headings.some((h) => /\bfaq\b|frequently asked/i.test(h.text)), 15, "Add a short FAQ section with direct answers; it can also carry FAQ structured data."),
		check("answer", "Direct answer up front", lead >= 20 && lead <= 70, 20, "Open with a 20 to 70 word paragraph that answers the main question on its own."),
		check("structure", "Lists or tables", list, 15, "Add a list or table; answer engines lift structured facts more easily than prose."),
		check("depth", "Enough depth", words >= 600, 10, "Cover the topic in at least 600 words so the answer can be cited with context."),
		check("outline", "Clear outline", headings.length >= 3, 10, "Break the page into at least three subheadings."),
		check("summary", "Meta description", description.length >= 50 && description.length <= 160, 10, "Write a 50 to 160 character description that states the answer."),
	];
	return { score: checks.reduce((sum, c) => sum + (c.ok ? c.weight : 0), 0), checks };
}
