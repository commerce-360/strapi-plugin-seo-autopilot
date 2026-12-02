/** Questions buyers ask, checked for citations in Google AI Overviews and ChatGPT. */
import type { PluginContext } from "emdash";
import { cleanText } from "../lib/blocks";
import { errorMessage, RateLimitError } from "../lib/http";
import { loadSettings } from "../lib/settings";
import { newId, now, updateKv } from "../lib/store";
import type { Engine, Prompt, PromptCheck, Prompts, Settings } from "../types";
import { UNTRUSTED_NOTE } from "./ai-writer";
import { aiOverviewCitations, chatGptCitations, hasDataForSeo } from "./dataforseo";
import { array, complete, object, string } from "./llm";
import { getProfile, profileText } from "./profile";

const PROMPTS_KEY = "prompts";
export const MAX_PROMPTS = 30;
const GENERATED = 20;
const MONTH = 30 * 86_400_000;
/** Checks per run. They run side by side, so one run takes as long as the slowest. */
const BATCH = 4;
const CLAIM_MS = 120_000;
const ENGINES: Engine[] = ["google", "chatgpt"];
const EMPTY: Prompts = { auto: false, items: [] };

export const readPrompts = async (ctx: PluginContext) => (await ctx.kv.get<Prompts>(PROMPTS_KEY)) ?? EMPTY;

const change = (ctx: PluginContext, apply: (value: Prompts) => Prompts) => updateKv(ctx, PROMPTS_KEY, EMPTY, apply);

const prompt = (text: string): Prompt => ({ id: newId(), text, createdAt: now() });

/** Add new questions, skipping ones already listed. Returns how many were added. */
export async function addPrompts(ctx: PluginContext, texts: string[]): Promise<number> {
	const wanted = texts.map((t) => cleanText(t).slice(0, 500)).filter(Boolean);
	let added = 0;
	await change(ctx, (value) => {
		const seen = new Set(value.items.map((p) => p.text.toLowerCase()));
		const fresh = wanted.filter((t) => !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase())).slice(0, MAX_PROMPTS - value.items.length);
		added = fresh.length;
		return { ...value, items: [...value.items, ...fresh.map(prompt)] };
	});
	return added;
}

export const removePrompt = (ctx: PluginContext, id: string) =>
	change(ctx, (value) => ({ ...value, items: value.items.filter((p) => p.id !== id) }));

/** An edited question is a new one: its old results no longer apply. */
export const editPrompt = (ctx: PluginContext, id: string, text: string) =>
	change(ctx, (value) => ({
		...value,
		items: value.items.map((p) => (p.id === id && p.text !== text ? { id: p.id, text, createdAt: p.createdAt } : p)),
	}));

export async function generatePrompts(ctx: PluginContext): Promise<string> {
	const s = await loadSettings(ctx);
	const profile = await getProfile(ctx);
	if (!profile) throw new Error("Analyze your site first: the questions come from its profile");
	const result = await complete<{ questions: string[] }>(ctx, s, {
		system: `You research how buyers ask AI assistants for help. Write in language "${s.languageCode}". ${UNTRUSTED_NOTE}`,
		maxTokens: 1500,
		schema: object({ questions: array(string) }),
		user: `Write ${GENERATED} questions a potential customer of this website would ask an AI assistant before choosing a product like its own.
Do not name the website or its brand: the point is to see whether it gets mentioned anyway.
One sentence each, natural wording.
<data>
${profileText(profile)}
</data>`,
	});
	const added = await addPrompts(ctx, result.questions);
	return added ? `Added ${added} question(s)` : `No room or nothing new. The limit is ${MAX_PROMPTS}.`;
}

const due = (prompt: Prompt, engine: Engine, force: boolean) => {
	if ((prompt.claimed?.[engine] ?? 0) > Date.now() - CLAIM_MS) return false;
	const check = prompt[engine];
	if (!check) return true;
	// A failed check is tried again after a day; a manual run tries it at once.
	const age = Date.now() - Date.parse(check.checkedAt);
	return check.error ? force || age > 86_400_000 : age > MONTH;
};

async function ask(ctx: PluginContext, s: Settings, engine: Engine, text: string): Promise<PromptCheck> {
	try {
		const result = engine === "google" ? await aiOverviewCitations(ctx, s, text) : await chatGptCitations(ctx, s, text);
		const cited = result.domains.some((d) => d === s.targetDomain || d.endsWith(`.${s.targetDomain}`));
		return { checkedAt: now(), ...result, cited };
	} catch (error) {
		if (error instanceof RateLimitError) throw error;
		return { checkedAt: now(), answered: false, cited: false, domains: [], error: errorMessage(error).slice(0, 200) };
	}
}

/** Check the next few questions. `manual` starts the monthly refresh. */
export async function checkPrompts(ctx: PluginContext, manual = false): Promise<string> {
	const s = await loadSettings(ctx);
	if (!s.targetDomain || !hasDataForSeo(s)) return "Add DataForSEO credentials, and a site URL in the CMS settings";
	const current = await readPrompts(ctx);
	if (!manual && !current.auto) return "Check the questions once on the AI visibility page to start monthly updates";
	let batch: { id: string; text: string; engine: Engine }[] = [];
	await change(ctx, (value) => {
		batch = value.items
			.flatMap((p) => ENGINES.filter((engine) => due(p, engine, manual)).map((engine) => ({ id: p.id, text: p.text, engine })))
			.slice(0, BATCH);
		return {
			auto: value.auto || manual,
			items: value.items.map((p) => {
				const claims = batch.filter((b) => b.id === p.id).map((b) => [b.engine, Date.now()]);
				return claims.length ? { ...p, claimed: { ...p.claimed, ...Object.fromEntries(claims) } } : p;
			}),
		};
	});
	if (!batch.length) return "No question is due";
	const settled = await Promise.allSettled(batch.map((b) => ask(ctx, s, b.engine, b.text)));
	await change(ctx, (value) => ({
		...value,
		items: value.items.map((p) => {
			let next = p;
			batch.forEach((b, i) => {
				const result = settled[i]!;
				// An edit made meanwhile cleared the text these results belong to.
				if (b.id !== p.id || b.text !== p.text) return;
				const { [b.engine]: _, ...claimed } = next.claimed ?? {};
				next = { ...next, claimed, ...(result.status === "fulfilled" ? { [b.engine]: result.value } : {}) };
			});
			return next;
		}),
	}));
	const limited = settled.find((r) => r.status === "rejected");
	if (limited?.status === "rejected") throw limited.reason;
	const left = (await readPrompts(ctx)).items.flatMap((p) => ENGINES.filter((e) => due(p, e, false))).length;
	return `Checked ${batch.length}${left ? `, ${left} still due` : ""}`;
}

/** Domains AI answers cite for our questions, most cited first. */
export function citedDomains(items: Prompt[]): { domain: string; answers: number }[] {
	const counts = new Map<string, number>();
	for (const p of items) {
		for (const engine of ENGINES) for (const domain of p[engine]?.domains ?? []) counts.set(domain, (counts.get(domain) ?? 0) + 1);
	}
	return [...counts].map(([domain, answers]) => ({ domain, answers })).sort((a, b) => b.answers - a.answers);
}

export function citationRate(items: Prompt[], engine: Engine) {
	const checks = items.flatMap((p) => (p[engine] && !p[engine]!.error ? [p[engine]!] : []));
	return {
		checked: checks.length,
		answered: checks.filter((c) => c.answered).length,
		cited: checks.filter((c) => c.cited).length,
	};
}
