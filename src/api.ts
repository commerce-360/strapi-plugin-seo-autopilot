/**
 * JSON routes behind the React admin pages: `view` returns a page's data, `action` runs a button or form.
 */
import type { PluginContext } from "emdash";
import { errorMessage } from "./lib/http";
import { loadSettings, SECRET_KEYS, TEXT_KEYS } from "./lib/settings";
import { store, updateKv } from "./lib/store";
import { writingFormats } from "./lib/writing-formats";
import { COMPETITOR_RANKS_KEY, isViewName, loadView, SUGGESTED_KEY } from "./loaders";
import { DEFAULT_SECTIONS, MAX_SECTIONS } from "./services/ai-writer";
import { refreshBacklinks } from "./services/backlinks";
import { flagMention, refreshMentions, suggestReply } from "./services/mentions";
import { competitorDomains, domainRanks } from "./services/treg";
import { runDigest } from "./services/digest";
import { checkSite, crawlStep, inspectStep, runOnPage, speedStep } from "./services/health";
import { listCompetitors, refreshOverview, removeCompetitor, saveCompetitor } from "./services/insights";
import { saveImageGenerationSettings } from "./services/image-generation";
import { enqueue, runNextStep, startAudit } from "./services/jobs";
import { startKeywordDraft } from "./services/keyword-writer";
import { refreshKeywords, scoreKeywords } from "./services/keywords";
import { deleteList, readLists, removeFromList, saveToList, trackKeywords } from "./services/lists";
import { getProfile, learnSite, rateCompetitors, rateKeywords, readScores, saveProfile } from "./services/profile";
import { addPrompts, checkPrompts, editPrompt, generatePrompts, removePrompt } from "./services/prompts";
import { publishNow } from "./services/publish";
import { addToQueue, moveInQueue, pauseQueue, readQueue, removeFromQueue, runQueued, saveAutomation, saveSchedule, setQueueSlot, type NewItem } from "./services/queue";
import { checkRanks } from "./services/ranks";
import { refreshVisibility, runResearch } from "./services/research";
import { runNumbersUpdate } from "./services/numbers-update";
import { ensureSchedules } from "./services/schedules";
import { exitSetup, finishSetup, passStep } from "./services/setup";
import { fetchSetupKeywordMetrics } from "./services/setup-keywords";
import { checkSetup, type Check } from "./services/setup-check";
import { syncAnalytics, syncSearchConsole } from "./services/sync";
import type { Keyword } from "./types";
import type { Views } from "./views";

interface ActionInput {
	action_id: string;
	value: unknown;
	values: Record<string, unknown>;
}

export interface ActionResult {
	jobId?: string;
	type: "success" | "error" | "info";
	message: string;
	/** Competitor to show after the action. */
	domain?: string;
	/** Results of the setup check. */
	checks?: Check[];
	/** A drafted summary and reply for a mention. */
	reply?: { summary: string; reply: string };
}

const record = (value: unknown): Record<string, unknown> =>
	value && typeof value === "object" ? (value as Record<string, unknown>) : {};

export async function view(ctx: PluginContext, input: unknown) {
	const name = String(record(input).name ?? "");
	if (!isViewName(name)) throw new Error("Unknown view");
	const { cursor, researchId } = record(input);
	if (name === "researchHistory") return loadView(ctx, name, typeof cursor === "string" ? cursor : undefined);
	if (name === "savedResearch") return loadView(ctx, name, typeof researchId === "string" ? researchId : undefined);
	// The top bar asks on every page, next to the page's own view.
	if (name !== "nav" && name !== "keywordStatus") await ensureSchedules(ctx);
	return loadView(ctx, name, name === "writer" ? text(record(input).job, 80) : undefined);
}

/** Returns true when the stored AI key was removed because it belongs to another endpoint. */
async function saveSettings(ctx: PluginContext, values: Record<string, unknown>): Promise<boolean> {
	const before = await loadSettings(ctx);
	const writes: Promise<void>[] = [];
	for (const key of SECRET_KEYS) {
		const value = values[key];
		if (typeof value === "string" && value.trim()) writes.push(ctx.settings.set(key, value.trim()));
	}
	for (const key of TEXT_KEYS) {
		const value = values[key];
		if (typeof value === "string") writes.push(ctx.settings.set(key, value.trim()));
	}
	const location = Number(values.locationCode);
	if (Number.isInteger(location) && location > 0) writes.push(ctx.settings.set("locationCode", location));
	for (const key of ["budgetUsd", "budgetTokens", "digestDay", "keywordLimit"]) {
		if (values[key] === undefined) continue;
		const amount = Number(values[key]);
		if (Number.isFinite(amount) && amount >= -1) writes.push(ctx.settings.set(key, amount));
	}
	if (values.numbersHour !== undefined) {
		const hour = Number(values.numbersHour);
		if (Number.isInteger(hour) && hour >= 0 && hour <= 23) writes.push(ctx.settings.set("numbersHour", hour));
	}
	if (values.numbersWeekday !== undefined) {
		const day = Number(values.numbersWeekday);
		if (Number.isInteger(day) && day >= 0 && day <= 6) writes.push(ctx.settings.set("numbersWeekday", day));
	}
	await Promise.all(writes);
	// A key is never sent to a different provider or address than the one it was saved for.
	const after = await loadSettings(ctx);
	const moved = before.llmProvider !== after.llmProvider || before.llmBaseUrl !== after.llmBaseUrl;
	const typed = typeof values.llmApiKey === "string" && values.llmApiKey.trim();
	if (!moved || typed || !before.llmApiKey) return false;
	await ctx.settings.set("llmApiKey", "");
	return true;
}

const text = (value: unknown, max = 200) => String(value ?? "").trim().slice(0, max);

const optional = (value: unknown) => (value === "" || value === null || value === undefined || !Number.isFinite(Number(value)) ? null : Number(value));

async function handle(ctx: PluginContext, input: ActionInput): Promise<ActionResult> {
	const db = store(ctx);
	const { values } = input;
	const value = typeof input.value === "string" ? input.value : "";
	const done = (message: string, type: ActionResult["type"] = "success"): ActionResult => ({ type, message });
	const post = async () => {
		const found = await db.tracked.get(value);
		if (!found) throw new Error("That post is no longer listed");
		return found;
	};

	if (["writer_keyword","writer_start","audit"].includes(input.action_id)) {
		const s=await loadSettings(ctx);
		const missing=[!s.tregToken && "Treg",!s.llmApiKey && "AI provider"].filter(Boolean);
		if(missing.length) return done("Connect "+missing.join(" and ")+" in Settings before starting this job.","error");
	}
	switch (input.action_id) {
		case "save_settings": {
			const keyRemoved = await saveSettings(ctx, values);
			await ensureSchedules(ctx);
			return keyRemoved ? done("Settings saved. Enter the API key for the new AI provider.", "info") : done("Settings saved");
		}
		case "numbers_run":
			return done(await runNumbersUpdate(ctx), "info");
		case "check_setup":
			return { ...done("Setup checked", "info"), checks: await checkSetup(ctx, value) };
		case "save_image_generation":
			await saveImageGenerationSettings(ctx, values);
			return done("Image generation settings saved");
		case "digest_send":
			return done(await runDigest(ctx, true), "info");

		case "mentions_refresh":
			return done(await refreshMentions(ctx), "info");
		case "mention_flag": {
			// Several flags may change together: `read`, `saved`, `ignored` as "1" or "0".
			const change = Object.fromEntries(
				(["read", "saved", "ignored"] as const).flatMap((key) => (values[key] === undefined ? [] : [[key, values[key] === "1"]])),
			);
			await flagMention(ctx, value, change);
			return done("Saved");
		}
		case "mention_reply": {
			const { summary, reply } = await suggestReply(ctx, value);
			return { ...done("Reply drafted", "info"), reply: { summary, reply } };
		}

		case "overview_refresh":
			await refreshOverview(ctx);
			return done("Domain data updated");
		case "sync_now":
			return done(await syncSearchConsole(ctx), "info");
		case "ga4_now":
			return done(await syncAnalytics(ctx), "info");

		case "track":
		case "untrack": {
			const found = await post();
			const tracking = input.action_id === "track";
			if (tracking && !found.keyword) return done("Set a keyword for this post first", "info");
			// A keyword tracked on its own has nothing left once tracking stops.
			if (!tracking && !found.entryId) await db.tracked.delete(value);
			else await db.tracked.put(value, { ...found, tracking, taskId: "", lastCheckedAt: tracking ? "" : found.lastCheckedAt });
			return done(tracking ? "Tracking daily" : "Tracking stopped");
		}
		case "set_keyword": {
			const found = await post();
			const keyword = String(values.keyword ?? "").trim().toLowerCase().slice(0, 200);
			if (!keyword) return done("Enter a keyword", "info");
			await db.tracked.put(value, { ...found, keyword, keywordManual: true, history: [], position: null, delta7: null, delta30: null, aiOverview: undefined, taskId: "", lastCheckedAt: "" });
			return done("Keyword saved");
		}
		case "check_ranks":
			return done(await checkRanks(ctx), "info");
		case "inspect": {
			const settings=await loadSettings(ctx);
			if (!settings.gscServiceAccount && settings.reportDate) return done(await inspectStep(ctx,1),"info");
			// Move it to the front of the queue and inspect now.
			await db.tracked.put(value, { ...(await post()), inspectedAt: "" });
			return done(await inspectStep(ctx, 1), "info");
		}
		case "inspect_batch":
			return done(await inspectStep(ctx), "info");
		case "audit": {
			const found = await post();
			// The suggestion may be about another query than the post's own keyword.
			const keyword = text(values.keyword) || found.keyword;
			if (!keyword || !found.entryId) return done("Set a keyword for this post first", "info");
			const jobId = await startAudit(ctx, value, { ...found, keyword });
			return { ...done("Refresh audit queued. Progress is on the Writer page."), jobId };
		}
		case "delete_guideline":
			await db.guidelines.delete(value);
			return done("Guideline removed");

		case "onpage_run":
			return done(await runOnPage(ctx));
		case "published_html":
			return done(await checkSite(ctx),"info");
		case "crawl_run":
			return done(await crawlStep(ctx, true), "info");
		case "speed_run":
			return done(await speedStep(ctx, true), "info");

		case "writer_keyword": {
			const keyword = text(values.keyword);
			if (!keyword) return done("Enter a target keyword", "error");
			const cluster = Array.isArray(values.cluster) ? values.cluster.slice(0, 12).map((term) => text(term)) : [];
			return { ...done("Writer job ready to view"), jobId: await startKeywordDraft(ctx, keyword, cluster) };
		}
		case "writer_start": {
			const keyword = text(values.keyword);
			if (!keyword) return done("Enter a target keyword", "info");
			const [format] = writingFormats([values.format]);
			const sections = Math.min(Number(values.sections) || DEFAULT_SECTIONS, MAX_SECTIONS);
			const notes = text(values.notes, 1000);
			const cluster: Keyword[] = text(values.cluster, 2000)
				.split("\n")
				.map((k) => k.trim())
				.filter(Boolean)
				.slice(0, 12)
				.map((k) => ({ keyword: k, volume: null, difficulty: null, intent: null }));
			const jobId = await enqueue(ctx, { kind: "draft", keyword, format, sections, notes, cluster, holdBrief: values.holdBrief === true, imagePrompts: values.imagePrompts === true });
			return { ...done("Draft job queued"), jobId };
		}
		case "writer_resume": {
			const current = await db.jobs.getVersioned(value);
			if (!current || current.value.status !== "brief_ready" || !current.value.brief) return done("This brief is no longer waiting for review", "info");
			const job = current.value;
			const intent = text(values.intent, 1000) || current.value.brief.intent;
			const applied = await db.jobs.compareAndSet(value, current.revision, {
				...job,
				brief: { ...current.value.brief, intent },
				status: "queued",
				holdBrief: false,
			});
			return done(applied.applied ? "Draft writing queued" : "This brief was already changed", applied.applied ? "success" : "info");
		}
		case "writer_step":
			return done(await runNextStep(ctx), "info");
		case "retry_job": {
			const job = await db.jobs.get(value);
			if (job) await db.jobs.put(value, { ...job, status: "queued", attempts: 0, error: "", processing: false, lockedUntil: 0, updatedAt: new Date().toISOString() });
			return done("Job queued again");
		}
		case "cancel_job": {
			const job = await db.jobs.get(value);
			// A paused job is locked too, but it is not running.
			if (job && job.lockedUntil > Date.now() && (job.processing || !job.error)) return done("A step is running. Try again shortly.", "info");
			await db.jobs.delete(value);
			return done("Job cancelled");
		}

		case "research_run": {
			const query = String(values.query ?? "").trim().slice(0, 300);
			if (!query) return done("Enter a keyword or URL", "info");
			await runResearch(ctx, query);
			return done("Research complete");
		}
		case "competitor_add": {
			const inputs = text(values.domains ?? values.domain ?? value, 1000).split("\n").filter(Boolean);
			const added: string[] = [];
			// One at a time: each save rewrites the stored list.
			for (const input of inputs.length ? inputs : [""]) added.push(await saveCompetitor(ctx, input));
			// The score is extra: a missing AI key or a failed request leaves it empty.
			const scores = await readScores(ctx);
			await rateCompetitors(ctx, added.filter((d) => scores[d] === undefined)).catch(() => {});
			await scoreKeywords(ctx).catch(() => {});
			return { ...done(added.length > 1 ? `Added ${added.length} competitors` : "Competitor updated"), domain: added.at(-1)! };
		}
		case "competitor_suggest": {
			const suggested = await competitorDomains(ctx, await loadSettings(ctx));
			await ctx.kv.set(SUGGESTED_KEY, suggested);
			const [profile, added] = await Promise.all([getProfile(ctx), listCompetitors(ctx)]);
			const all = [...suggested, ...added].map((c) => c.domain).concat(profile?.competitors ?? []);
			const unrated = await rateCompetitors(ctx, all).then(
				() => "",
				(error: unknown) => `. Not scored: ${error instanceof Error ? error.message : String(error)}`,
			);
			return done(`Found ${suggested.length} domain(s)${unrated}`);
		}
		case "competitor_ranks": {
			const { competitors, suggested } = (await loadView(ctx, "competitors")) as Views["competitors"];
			const targets = [...competitors, ...suggested].map(({ domain }) => domain);
			if (!targets.length) return done("Add or suggest a competitor first", "info");
			const ranks = await domainRanks(ctx, await loadSettings(ctx), targets);
			await updateKv<Record<string, number>>(ctx, COMPETITOR_RANKS_KEY, {}, (stored) => ({ ...stored, ...ranks }));
			return done(`Updated domain rank for ${Object.keys(ranks).length} competitor(s)`);
		}
		case "competitor_remove":
			await removeCompetitor(ctx, value);
			return done("Competitor removed");
		case "competitor_refresh":
			await saveCompetitor(ctx, value);
			await scoreKeywords(ctx).catch(() => {});
			return done("Competitor updated");
		case "visibility_refresh":
			await refreshVisibility(ctx);
			return done("AI visibility updated");

		case "learn_site": {
			const message = await learnSite(ctx);
			const { suggestions } = (await loadView(ctx, "setup")) as Views["setup"];
			const unrated = await rateKeywords(ctx, suggestions.map((s) => s.keyword)).then(
				() => "",
				(error: unknown) => `. Keywords not scored: ${errorMessage(error)}`,
			);
			return done(`${message}${unrated}`);
		}
		case "keywords_score":
			return done(await scoreKeywords(ctx));
		case "keywords_rate":
			return done(`Scored ${await rateKeywords(ctx, text(values.keywords, 20_000).split("\n"))} keyword(s)`);
		case "setup_keyword_metrics": {
			const [{ suggestions }, settings] = await Promise.all([
				loadView(ctx, "setup") as Promise<Views["setup"]>,
				loadSettings(ctx),
			]);
			return done(await fetchSetupKeywordMetrics(ctx, settings, suggestions));
		}
		case "profile_save":
			await saveProfile(ctx, values);
			return done("Profile saved");
		case "setup_pass":
			await passStep(ctx, value);
			return done("Step saved");
		case "setup_exit":
			await exitSetup(ctx);
			return done("Setup closed. Reopen it from the bottom of Overview.", "info");
		case "setup_finish":
			await finishSetup(ctx);
			return done("Setup finished");

		case "keywords_refresh":
			return done(await refreshKeywords(ctx), "info");
		case "list_add": {
			const keyword = text(values.keyword);
			if (!keyword) return done("Choose a keyword", "info");
			const name = await saveToList(ctx, text(values.list, 80), [
				{
					keyword,
					volume: optional(values.volume),
					difficulty: optional(values.difficulty),
					intent: text(values.intent, 30) || null,
				},
			]);
			return done(`Saved to "${name}"`);
		}
		case "list_add_many": {
			const items = (JSON.parse(String(values.items ?? "[]")) as Record<string, unknown>[]).flatMap((item) => {
				const keyword = text(item.keyword);
				return keyword
					? [{ keyword, volume: optional(item.volume), difficulty: optional(item.difficulty), intent: text(item.intent, 30) || null }]
					: [];
			});
			if (!items.length) return done("Choose a keyword", "info");
			const name = await saveToList(ctx, text(values.list, 80), items);
			return done(`Saved to "${name}"`);
		}
		case "list_add_topic": {
			// `researchId|clusterIndex`
			const [id = "", index] = value.split("|");
			const cluster = (await db.research.get(id))?.clusters?.[Number(index)];
			if (!cluster) return done("That topic is no longer there", "info");
			const name = await saveToList(ctx, cluster.name, cluster.keywords);
			return done(`Saved to "${name}"`);
		}
		case "list_remove":
			await removeFromList(ctx, value, String(values.keyword ?? ""));
			return done("Keyword removed");
		case "list_delete":
			await deleteList(ctx, value);
			return done("List deleted");
		case "list_track": {
			const list = (await readLists(ctx)).find((l) => l.id === value);
			if (!list) return done("That list is no longer there", "info");
			const added = await trackKeywords(ctx, list.keywords.map((k) => k.keyword));
			return done(added ? `Tracking ${added} more keyword(s) daily` : "All of them are tracked already", added ? "success" : "info");
		}
		case "track_keyword": {
			const added = await trackKeywords(ctx, text(values.keywords ?? values.keyword, 8000).split("\n"));
			const message = added > 1 ? `Tracking ${added} keywords daily` : "Tracking daily";
			return done(added ? message : "Already tracked", added ? "success" : "info");
		}

		case "queue_add": {
			const items = (JSON.parse(String(values.items ?? "[]")) as Record<string, unknown>[]).map(
				(item): NewItem => ({
					keyword: text(item.keyword),
					cluster: Array.isArray(item.cluster) ? item.cluster.map((k) => text(k)) : [],
					postKey: text(item.postKey),
				}),
			);
			const added = await addToQueue(ctx, items);
			return done(added ? `Added ${added} to the queue` : "Already queued, or the queue is full", added ? "success" : "info");
		}
		case "queue_schedule":
			await saveSchedule(ctx, {
				days: text(values.days).split(",").filter(Boolean).map(Number),
				hour: Number(values.hour),
				weeklySlots: values.weeklySlots,
				timeZone: values.timeZone,
				keepSchedule: values.keepSchedule === true,
				formats: writingFormats(values.formats ?? [values.format]),
				sections: Number(values.sections),
			});
			await ensureSchedules(ctx);
			return done("Schedule saved");
		case "queue_assign_slot":
			await setQueueSlot(ctx, value, values.time === null ? null : Number(values.time));
			return done(values.time === null ? "Returned to the writing queue" : "Writing time saved");
		case "queue_automation": {
			const on = (key: string) => values[key] === true || values[key] === "true";
			await saveAutomation(ctx, {
				autoFill: on("autoFill"),
				autoResearch: values.autoResearch === undefined ? undefined : on("autoResearch"),
				fillBelow: Number(values.fillBelow),
				autoPublish: on("autoPublish"),
				holdHours: Number(values.holdHours),
				maxPerWeek: Number(values.maxPerWeek),
				autoRefresh: on("autoRefresh"),
			});
			await ensureSchedules(ctx);
			return done("Automation saved");
		}
		case "autopost_publish":
			return done(await publishNow(ctx, value));
		case "queue_pause":
			await pauseQueue(ctx, value === "on");
			return done(value === "on" ? "Queue paused" : "Queue resumed");
		case "queue_move":
			await moveInQueue(ctx, value, text(values.targetId) || (Number(values.by) < 0 ? -1 : 1));
			return done("Order saved");
		case "queue_remove":
			await removeFromQueue(ctx, value);
			return done("Removed from the queue");
		case "queue_run": {
			const message = await runQueued(ctx, value);
			const item = (await readQueue(ctx)).sent.find(({ id }) => id === value);
			return { ...done(message, "info"), jobId: item?.jobId || undefined };
		}

		case "prompts_generate":
			return done(await generatePrompts(ctx));
		case "prompt_add":
			return (await addPrompts(ctx, [text(values.text, 500)])) ? done("Question added") : done("Empty, already listed, or the list is full", "info");
		case "prompt_edit": {
			const question = text(values.text, 500);
			if (!question) return done("Enter a question", "info");
			await editPrompt(ctx, value, question);
			return done("Question saved");
		}
		case "prompt_remove":
			await removePrompt(ctx, value);
			return done("Question removed");
		case "prompts_check":
			return done(await checkPrompts(ctx, true), "info");

		case "backlinks_refresh":
			return done(await refreshBacklinks(ctx), "info");

		default:
			return done("Unknown action", "error");
	}
}

export async function action(ctx: PluginContext, input: unknown): Promise<ActionResult> {
	const { action_id, value, values } = record(input);
	try {
		return await handle(ctx, { action_id: String(action_id ?? ""), value, values: record(values) });
	} catch (error) {
		return { type: "error", message: errorMessage(error).slice(0, 300) };
	}
}
