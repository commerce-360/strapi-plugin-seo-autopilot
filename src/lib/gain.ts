/**
 * Estimated extra clicks a month behind a suggestion, and the weight that ranks one against another.
 * Rough on purpose: it orders the work, it does not forecast traffic. Pure.
 */
import { expectedCtr } from "./format";

/** Where a page we improve, and a page we write, are assumed to end up. */
const REFRESH_TARGET = 3;
const NEW_TARGET = 5;
/** Share of a result's usual clicks added by being cited in the answer above it. */
const CITATION_LIFT = 0.5;

/** For a score or intent we do not have. */
const UNSCORED = 0.7;
const UNKNOWN_INTENT = 0.6;
const INTENT_WEIGHT: Record<string, number> = { transactional: 1, commercial: 0.8, navigational: 0.8, informational: 0.4 };
const UNKNOWN_DIFFICULTY = 30;

export const rankUp = (searches: number, position: number) =>
	searches * Math.max(expectedCtr(REFRESH_TARGET) - expectedCtr(position), 0);

export const citation = (searches: number, position: number) => searches * expectedCtr(position) * CITATION_LIFT;

export const newPage = (searches: number) => searches * expectedCtr(NEW_TARGET);

/** Clicks missing against the usual click rate for the position. */
export const missedClicks = (impressions: number, position: number, ctr: number) =>
	impressions * Math.max(expectedCtr(position) - ctr, 0);

/** 0 to 1: how much a keyword's clicks are worth to us. `score` is the AI relevance, 0 to 100. */
export const worth = (score: number | undefined, intent: string | null | undefined, learned: Record<string, number> = {}) =>
	(score === undefined ? UNSCORED : score / 100) *
	(INTENT_WEIGHT[intent?.toLowerCase() ?? ""] ?? UNKNOWN_INTENT) *
	// What published posts of that intent earned against the estimate.
	(learned[intent?.toLowerCase() || "unknown"] ?? 1);

/** 0 to 1: how likely we are to get there. */
export const ease = (difficulty: number | null) => 1 - Math.min(difficulty ?? UNKNOWN_DIFFICULTY, 90) / 100;
