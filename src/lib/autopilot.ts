/** Rules the autopilot applies before it publishes, after it publishes and when it learns. Pure. */
import type { AutoPost, OutcomeCheck } from "../types";
import { bodyToText } from "./blocks";
import { bodyLinks, internalPath, mentions, terms } from "./links";

export const MIN_WORDS = 600;
const MAX_TITLE = 70;
const MIN_DESCRIPTION = 50;
const MAX_DESCRIPTION = 170;
/** Titles this alike are the same article. */
const SAME_TITLE = 0.8;
/** Keywords this alike belong on one page. */
export const SAME_KEYWORD = 0.6;
const PLACEHOLDER = /\b(lorem ipsum|TODO|TBD|as an ai (language )?model)\b|\[insert[^\]]*\]/i;

/** Share of words two phrases have in common, 0 to 1. */
export function overlap(a: string, b: string): number {
	const left = new Set(terms(a));
	const right = new Set(terms(b));
	if (!left.size || !right.size) return 0;
	const shared = [...left].filter((word) => right.has(word)).length;
	return shared / (left.size + right.size - shared);
}

export interface DraftFacts {
	title: string;
	description: string;
	body: unknown;
	missingRequiredImage?: boolean;
	keyword: string;
	/** Our domain, to tell internal links from outside ones. */
	domain: string;
	/** Paths and titles of pages already published. */
	pages: { path: string; title: string }[];
}

/** Why a draft is not fit to publish unattended. Empty when it is. */
export function publishProblems(facts: DraftFacts): string[] {
	const problems: string[] = [];
	if (facts.missingRequiredImage) problems.push("Add an image before auto-publishing");
	const text = bodyToText(facts.body);
	const words = text.split(/\s+/).filter(Boolean).length;
	if (/\[source needed\]/i.test(text)) problems.push("Has claims marked [source needed]");
	if (words < MIN_WORDS) problems.push(`Only ${words} words, the minimum is ${MIN_WORDS}`);
	if (text.split("\n").filter((line) => /^#{2,6}\s/.test(line)).length < 2) problems.push("Fewer than two headings");
	if (PLACEHOLDER.test(text)) problems.push("Contains placeholder text");
	if (facts.keyword && !mentions(text, facts.keyword)) problems.push("Never mentions its keyword");
	if (!facts.title.trim() || facts.title.length > MAX_TITLE) problems.push(`Title missing or over ${MAX_TITLE} characters`);
	const description = facts.description.trim();
	if (description.length < MIN_DESCRIPTION || description.length > MAX_DESCRIPTION) {
		problems.push(`Description should be ${MIN_DESCRIPTION} to ${MAX_DESCRIPTION} characters`);
	}
	const known = new Set(facts.pages.map((page) => page.path));
	for (const href of bodyLinks(facts.body)) {
		const path = internalPath(href, facts.domain);
		if (path) {
			if (!known.has(path)) problems.push(`Links to a page that is not published: ${path}`);
		} else if (!/^(https:\/\/|mailto:|#)/i.test(href)) {
			problems.push(`Link with an unsafe address: ${href.slice(0, 80)}`);
		}
	}
	const twin = facts.pages.find((page) => overlap(page.title, facts.title) >= SAME_TITLE);
	if (twin) problems.push(`Title is almost the same as "${twin.title}"`);
	return [...new Set(problems)].slice(0, 8);
}

/** Days after publishing when results are read. */
export const CHECK_DAYS = [28, 56] as const;
const WEAK_CLICKS = 5;
const WEAK_POSITION = 20;

/** A post that earns almost nothing and does not rank on the first two pages. */
export const isWeak = (check: Pick<OutcomeCheck, "clicks" | "position">) =>
	check.clicks < WEAK_CLICKS && (check.position === null || check.position > WEAK_POSITION);

export const ageInDays = (since: string, now = Date.now()) => (now - Date.parse(since)) / 86_400_000;

/** The next check a published post is due for. */
export const dueCheck = (post: Pick<AutoPost, "publishedAt" | "checks">, now = Date.now()): (typeof CHECK_DAYS)[number] | null =>
	CHECK_DAYS.find((day) => ageInDays(post.publishedAt, now) >= day && !post.checks.some((c) => c.day === day)) ?? null;

const MIN_OUTCOMES = 3;
const SMOOTHING = 5;
const WEIGHT_RANGE = [0.5, 1.5] as const;

export const intentKey = (intent: string | null | undefined) => intent?.toLowerCase() || "unknown";

/**
 * Per intent, how far real clicks fell from the estimate, pulled toward 1 while few posts are known.
 * Only intents with at least three read posts change.
 */
export function learnWeights(posts: AutoPost[]): Record<string, number> {
	const groups = new Map<string, { clicks: number; gain: number; count: number }>();
	for (const post of posts) {
		const check = post.checks.at(-1);
		if (!check || !post.gain) continue;
		const group = groups.get(intentKey(post.intent)) ?? { clicks: 0, gain: 0, count: 0 };
		group.clicks += check.clicks;
		group.gain += post.gain;
		group.count++;
		groups.set(intentKey(post.intent), group);
	}
	const weights: Record<string, number> = {};
	for (const [intent, group] of groups) {
		if (group.count < MIN_OUTCOMES) continue;
		const ratio = (group.clicks + SMOOTHING) / (group.gain + SMOOTHING);
		weights[intent] = Math.round(Math.min(Math.max(ratio, WEIGHT_RANGE[0]), WEIGHT_RANGE[1]) * 100) / 100;
	}
	return weights;
}
