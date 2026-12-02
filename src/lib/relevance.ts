/** Decides which keywords are worth suggesting: on topic, with a useful intent, and not a brand lookup. Pure. */
import type { SiteProfile } from "../types";
import { isBranded } from "./keywords";
import { terms } from "./links";

/** Lowest AI relevance score a keyword may have. 50 is a related topic. */
export const MIN_RELEVANCE = 50;
/** Competitors scored lower do not feed the content gap. */
export const MIN_COMPETITOR = 60;

/** A competitor's name next to one of these is a comparison search, which we can answer. */
const COMPARISON = /\b(alternatives?|vs|versus|compare[ds]?|comparison|competitors?|migrat\w+|switch\w*)\b/i;

export interface FilterInput {
	/** AI relevance by lowercase keyword. */
	scores: Record<string, number>;
	brandTerms: string[];
	competitorDomains: string[];
	profile: SiteProfile | null;
	/** An AI key is set, so keywords can be scored. */
	canScore: boolean;
}

export interface Candidate {
	keyword: string;
	intent?: string | null;
}

/** Edits between two words. Swapped neighbouring letters count as one. */
export function editDistance(a: string, b: string): number {
	let before: number[] = [];
	let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
	for (let i = 1; i <= a.length; i++) {
		const row = [i];
		for (let j = 1; j <= b.length; j++) {
			let cost = Math.min(previous[j]! + 1, row[j - 1]! + 1, previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
			if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cost = Math.min(cost, before[j - 2]! + 1);
			row.push(cost);
		}
		before = previous;
		previous = row;
	}
	return previous[b.length]!;
}

/** A misspelling keeps the first letter, which stops "email" from reading as a typo of "gmail". */
function isTypo(word: string, brand: string): boolean {
	if (brand.length < 5 || word[0] !== brand[0]) return false;
	const allowed = brand.length >= 10 ? 2 : 1;
	return Math.abs(word.length - brand.length) <= allowed && editDistance(word, brand) <= allowed;
}

/** Single words and neighbouring pairs, so "mail flair" is compared as one name. */
function spellings(keyword: string): string[] {
	const words = terms(keyword);
	return [...words, ...words.slice(1).map((word, i) => words[i] + word)];
}

const squeeze = (text: string) => terms(text).join("");

export function keywordFilter({ scores, brandTerms, competitorDomains, profile, canScore }: FilterInput) {
	const topics = new Set([...(profile?.pillars ?? []), ...(profile?.seedKeywords ?? [])].flatMap(terms));
	const own = [...brandTerms, ...(profile?.brandTerms ?? [])];
	const ownNames = own.map(squeeze).filter(Boolean);
	// A domain such as mail.com names a topic of ours, not a brand to avoid.
	const rivals = [...new Set(competitorDomains.map((domain) => squeeze(domain.split(".")[0] ?? "")))].filter(
		(name) => name.length >= 4 && !topics.has(name),
	);

	const ownBrand = (keyword: string) =>
		isBranded(keyword, own) || spellings(keyword).some((word) => ownNames.some((name) => isTypo(word, name)));
	const rivalBrand = (keyword: string) =>
		spellings(keyword).some((word) => rivals.some((name) => word === name || (name.length >= 6 && word.includes(name)) || isTypo(word, name)));

	/** `ranked` is true for keywords we already rank for: those stay until a score says otherwise. */
	return ({ keyword, intent }: Candidate, ranked: boolean): boolean => {
		if (ownBrand(keyword)) return false;
		const comparison = COMPARISON.test(keyword);
		if (!comparison && (intent?.toLowerCase() === "navigational" || rivalBrand(keyword))) return false;
		const score = scores[keyword.trim().toLowerCase()];
		if (score !== undefined) return score >= MIN_RELEVANCE;
		if (ranked) return true;
		if (canScore) return false;
		return !topics.size || terms(keyword).some((word) => topics.has(word));
	};
}

export type KeywordFilter = ReturnType<typeof keywordFilter>;
