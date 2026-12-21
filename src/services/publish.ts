/**
 * Follows the drafts the queue started: checks them, publishes the ones that pass when that is on,
 * reads their results weeks later, and queues a refresh for those that earn nothing.
 */
import type { PluginContext } from "emdash";
import { appendBlocks, bodyToText, hasHeading } from "../lib/blocks";
import { ageInDays, CHECK_DAYS, dueCheck, isWeak, learnWeights, publishProblems, type DraftFacts } from "../lib/autopilot";
import { findBodyField, getEntry, listPublished, SUMMARY_FIELDS } from "../lib/content";
import { pagePath } from "../lib/format";
import { errorMessage } from "../lib/http";
import { draftHasImage } from "../lib/publish-images";
import { loadSettings } from "../lib/settings";
import { now, queryAll, store } from "../lib/store";
import type { AutoPost, DraftBlock, OutcomeCheck, Settings } from "../types";
import { changePosts, patchPost, readPosts, saveWeights } from "./autopilot";
import { gscEnabled } from "./google";
import { addToQueue, readQueue } from "./queue";
import { pageId } from "./sync";

/** Drafts looked at per run, to stay inside the time limit. */
const PER_RUN = 5;
const WEEK_MS = 7 * 86_400_000;

const keyOf = (post: AutoPost) => `${post.collection}:${post.entryId}`;

async function readFacts(ctx: PluginContext, s: Settings, post: AutoPost): Promise<{ facts: DraftFacts; published: boolean }> {
	const entry = await getEntry(ctx, post.collection, post.entryId);
	const schema = await ctx.schema!.getCollection(post.collection);
	if (!schema) throw new Error(`Collection "${post.collection}" does not exist`);
	const { slug } = findBodyField(schema);
	const summaryField = SUMMARY_FIELDS.find((field) => schema.fields.some((f) => f.slug === field));
	const seo = entry.data.seo as { description?: unknown } | undefined;
	const description = (summaryField && entry.data[summaryField]) ?? seo?.description ?? "";
	const body = entry.data[slug];
	const { entries } = await listPublished(ctx, s.trackedCollections);
	return {
		published: (entry as { status?: string }).status === "published",
		facts: {
			title: String(entry.data[schema.titleField ?? "title"] ?? ""),
			description: typeof description === "string" ? description : "",
			body,
			missingRequiredImage: !draftHasImage(entry, schema, body),
			keyword: post.keyword,
			domain: s.targetDomain,
			pages: entries
				.filter((item) => item.entry.id !== post.entryId)
				.map((item) => ({ path: item.path, title: String(item.entry.data[item.schema.titleField ?? "title"] ?? "") })),
		},
	};
}

/** Publish an entry. The host decides whether a plugin may. */
async function publishEntry(ctx: PluginContext, collection: string, id: string): Promise<void> {
	const content = ctx.content;
	if (!content?.getVersioned || !content.publish) throw new Error("Strapi publishing is disabled");
	const current = await content.getVersioned(collection, id);
	if (!current) throw new Error("The draft is gone");
	await content.publish(collection, id, { _rev: current._rev });
}

/** Publish now, whatever the checks say: a person decided. */
export async function publishNow(ctx: PluginContext, id: string): Promise<string> {
	const post = (await readPosts(ctx)).find((p) => p.id === id);
	if (!post?.entryId) throw new Error("There is no draft to publish yet");
	await publishEntry(ctx, post.collection, post.entryId);
	await patchPost(ctx, id, { state: "published", publishedAt: now(), byAutopilot: false, reasons: [] });
	return `Published "${post.keyword}"`;
}

const published = (posts: AutoPost[]) => posts.filter((p) => p.state === "published");

/** One pass: follow drafts, publish, apply refresh proposals. */
export async function publishStep(ctx: PluginContext): Promise<string> {
	const [queue, posts, s] = await Promise.all([readQueue(ctx), readPosts(ctx), loadSettings(ctx)]);
	const notes: string[] = [];
	const jobs = store(ctx).jobs;
	let work = 0;

	for (const post of posts) {
		if (work >= PER_RUN) break;
		try {
			if (post.state === "writing") {
				const job = await jobs.get(post.id);
				if (!job || job.status === "failed") {
					await patchPost(ctx, post.id, { state: "failed", reasons: [job?.error || "The job is gone"] });
				} else if (job.status === "done" && job.draft) {
					work++;
					const next = { ...post, collection: job.draft.collection, entryId: job.draft.id };
					const { facts, published: already } = await readFacts(ctx, s, next);
					const problems = publishProblems(facts);
					await patchPost(ctx, post.id, {
						collection: next.collection,
						entryId: next.entryId,
						readyAt: now(),
						reasons: problems,
						...(already ? { state: "published", publishedAt: now() } : { state: problems.length ? "blocked" : "ready" }),
					});
				}
				continue;
			}
			if (post.state === "blocked" || post.state === "ready") {
				work++;
				const { facts, published: already } = await readFacts(ctx, s, post);
				if (already) {
					await patchPost(ctx, post.id, { state: "published", publishedAt: now(), reasons: [] });
					continue;
				}
				const problems = publishProblems(facts);
				const week = published(posts).filter((p) => p.byAutopilot && Date.now() - Date.parse(p.publishedAt) < WEEK_MS).length;
				const held = Date.now() - Date.parse(post.readyAt) < queue.holdHours * 3_600_000;
				if (!queue.autoPublish || queue.paused || problems.length || held || week >= queue.maxPerWeek) {
					await patchPost(ctx, post.id, { state: problems.length ? "blocked" : "ready", reasons: problems });
					continue;
				}
				await publishEntry(ctx, post.collection, post.entryId);
				await patchPost(ctx, post.id, { state: "published", publishedAt: now(), byAutopilot: true, reasons: [] });
				notes.push(`Published "${post.keyword}"`);
				// Counted for the cap of this run too.
				posts.splice(posts.indexOf(post), 1, { ...post, state: "published", byAutopilot: true, publishedAt: now() });
			}
		} catch (error) {
			await patchPost(ctx, post.id, { reasons: [errorMessage(error).slice(0, 200)] });
			notes.push(`"${post.keyword}": ${errorMessage(error).slice(0, 120)}`);
		}
	}

	if (queue.autoRefresh && !queue.paused) {
		for (const post of posts) {
			if (!post.refreshJobId || post.refreshApplied) continue;
			const job = await jobs.get(post.refreshJobId);
			if (!job || job.status === "failed") await patchPost(ctx, post.id, { refreshApplied: true });
			else if (job.status === "done") notes.push(await applyRefresh(ctx, post));
		}
	}
	return notes.join(" ") || "Nothing to do";
}

/** Add the proposal's missing sections and description to the live post. Never touches other text. */
async function applyRefresh(ctx: PluginContext, post: AutoPost): Promise<string> {
	try {
		const proposal = await store(ctx).proposals.get(keyOf(post));
		const content = ctx.content;
		if (!proposal || !content?.getVersioned || !content.update || !content.publish) throw new Error("no proposal, or no permission to publish");
		const schema = await ctx.schema!.getCollection(post.collection);
		if (!schema) throw new Error("collection is gone");
		const body = findBodyField(schema);
		const current = await content.getVersioned(post.collection, post.entryId);
		if (!current) throw new Error("post is gone");
		const text = bodyToText(current.item.data[body.slug]);
		const blocks: DraftBlock[] = proposal.missing.filter((m) => !hasHeading(text, m.heading)).flatMap((m) => m.blocks);
		const summaryField = SUMMARY_FIELDS.find((field) => schema.fields.some((f) => f.slug === field));
		const data: Record<string, unknown> = {};
		if (blocks.length) data[body.slug] = appendBlocks(current.item.data[body.slug], blocks, body.format);
		if (summaryField && proposal.metaDescription.length >= 50 && proposal.metaDescription.length <= 170) data[summaryField] = proposal.metaDescription;
		if (Object.keys(data).length) {
			await content.update(post.collection, post.entryId, data);
			const saved = await content.getVersioned(post.collection, post.entryId);
			if (saved) await content.publish(post.collection, post.entryId, { _rev: saved._rev });
		}
		await patchPost(ctx, post.id, { refreshApplied: true });
		return `Refreshed "${post.keyword}": ${blocks.length ? `${proposal.missing.length} section(s)` : "no new sections"}.`;
	} catch (error) {
		// Left for a person: the proposal is in the post's editor panel.
		await patchPost(ctx, post.id, { refreshApplied: true, reasons: [`Refresh not applied: ${errorMessage(error).slice(0, 150)}`] });
		return `Could not apply the refresh of "${post.keyword}".`;
	}
}

/** Daily: read the results of posts that reached 28 or 56 days, queue refreshes, learn weights. */
export async function outcomesStep(ctx: PluginContext): Promise<string> {
	const [s, queue, posts] = await Promise.all([loadSettings(ctx), readQueue(ctx), readPosts(ctx)]);
	if (!gscEnabled(s) && !s.reportDate) return "Connect Search Console to read results";
	const due = published(posts).filter((post) => dueCheck(post));
	const { pages, tracked } = store(ctx);
	let weak = 0;
	for (const post of due) {
		const day = dueCheck(post)!;
		const known = await tracked.get(keyOf(post));
		const url = known?.url || (await ctx.content?.getPublicUrl?.(post.collection, post.entryId).catch(() => null)) || "";
		const page = url ? await pages.get(pageId(pagePath(url))) : undefined;
		if (s.reportDate && !gscEnabled(s) && !page) continue;
		const match = page?.queries.find((q) => q.query.toLowerCase() === post.keyword.toLowerCase());
		const check: OutcomeCheck = {
			day,
			at: now(),
			clicks: page?.clicks ?? 0,
			impressions: page?.impressions ?? 0,
			position: match?.position ?? page?.position ?? null,
			weak: false,
		};
		check.weak = isWeak(check);
		const queueRefresh = queue.autoRefresh && check.weak && !post.refreshQueued && ageInDays(post.publishedAt) >= CHECK_DAYS[0];
		if (queueRefresh) {
			weak++;
			await addToQueue(ctx, [{ keyword: post.keyword, postKey: keyOf(post), auto: true, intent: post.intent, gain: post.gain }], true);
		}
		await changePosts(ctx, (all) =>
			all.map((p) => (p.id === post.id ? { ...p, checks: [...p.checks.filter((c) => c.day !== day), check], refreshQueued: p.refreshQueued || queueRefresh } : p)),
		);
	}
	const weights = learnWeights(published(await readPosts(ctx)));
	await saveWeights(ctx, weights);
	return `Read ${due.length} post(s), ${weak} queued for refresh. Learned weights: ${Object.keys(weights).length ? Object.entries(weights).map(([k, v]) => `${k} ${v}`).join(", ") : "none yet"}.`;
}
