import type { PluginContext } from "emdash";
import { queueSchedule } from "../lib/queue-schedule";
import { loadSettings } from "../lib/settings";
import { hashId, now, store } from "../lib/store";
import type { Idea, Settings } from "../types";
import { EASY, pickIdeas } from "./keywords";
import { getProfile, rateKeywords, readKeywordScores } from "./profile";
import { readQueue } from "./queue";
import type { QueueResearchRun } from "./queue-research-types";
import { uniqueKeywords, wordClusters } from "./research";
import { hasTregToken, keywordIdeas } from "./treg";

const runKey = (s: Settings) => `queue:research:${hashId(JSON.stringify([s.targetDomain, s.languageCode, s.locationCode]))}`;

export async function readResearchIdeas(ctx: PluginContext, settings: Settings): Promise<Idea[]> {
	const [run, profile] = await Promise.all([ctx.kv.get<QueueResearchRun>(runKey(settings)), getProfile(ctx)]);
	if (!run || !profile) return [];
	const archive = store(ctx).research;
	const result = await archive.get(run.researchId) ?? (run.previousResult ? await archive.get(run.previousResult) : null);
	return result ? pickIdeas(result.keywords, profile, new Set()) : [];
}

export async function researchForQueue(ctx: PluginContext): Promise<string> {
	const queue = await readQueue(ctx);
	if (!queue.autoResearch || !queue.autoFill || queue.paused || !queueSchedule(queue).length) return "Queue research is inactive";
	if (queue.items.length >= queue.fillBelow) return "Queue has enough topics";
	const [settings, profile] = await Promise.all([loadSettings(ctx), getProfile(ctx)]);
	const seeds = [...new Set([...(profile?.seedKeywords ?? []), ...(profile?.pillars ?? [])].filter(Boolean))];
	if (!profile || !seeds.length) throw new Error("Add a seed keyword or topic pillar to the site profile");
	if (!hasTregToken(settings)) throw new Error("Add a Treg token in Settings");

	const key = runKey(settings);
	const previous = await ctx.kv.getVersioned<QueueResearchRun>(key);
	const today = now().slice(0, 10);
	const db = store(ctx);
	if (previous?.value.day !== today) {
		const index = ((previous?.value.index ?? -1) + 1) % seeds.length;
		const seed = seeds[index]!;
		const researchId = `queue-${today}-${hashId(key)}`;
		const last = previous?.value;
		const previousResult = last && (await db.research.get(last.researchId) ? last.researchId : last.previousResult);
		const run = { day: today, researchId, index, ...(previousResult ? { previousResult } : {}) };
		const claim = await ctx.kv.compareAndSet(key, previous?.revision ?? null, run);
		if (!claim.applied) return "Another run claimed today's seed";
		const keywords = uniqueKeywords(await keywordIdeas(ctx, settings, [seed], { ...EASY, limit: 50 }));
		await db.research.put(researchId, {
			createdAt: now(), seed, source: "keyword", keywords,
			clusters: wordClusters(keywords), serp: [], questions: [],
		});
		// Scoring gets its own cron invocation and can retry against the archived results.
		return `Saved ${keywords.length} ideas for "${seed}" in Keyword Research history`;
	}
	if (!await db.research.get(previous.value.researchId)) return "Today's research did not finish. The next seed runs tomorrow.";
	const ideas = await readResearchIdeas(ctx, settings);
	if (ideas.length && settings.llmApiKey) {
		const scores = await readKeywordScores(ctx);
		const missing = ideas.map((idea) => idea.keyword).filter((keyword) => scores[keyword.toLowerCase()] === undefined);
		if (missing.length) await rateKeywords(ctx, missing);
	}
	return `${ideas.length} on-topic candidate(s) for the next queue refill. See Keyword Research history.`;
}
