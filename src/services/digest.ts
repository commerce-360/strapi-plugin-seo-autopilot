/** Weekly email: KPI changes, top opportunities, new decays and new index problems. */
import type { PluginContext } from "emdash";
import { number, percent, position } from "../lib/format";
import { requestJson, ServiceError } from "../lib/http";
import { loadSettings } from "../lib/settings";
import { now } from "../lib/store";
import type { DailyTotal, Settings } from "../types";
import { RULES, topOpportunities } from "../lib/rules";
import { findOpportunities, loadOpportunityData, type OpportunityData } from "./opportunities";
import { DAILY_KEY } from "./sync";
import { kpis, type Kpis } from "./kpis";

const SENT_KEY = "digest:sent";

interface Sent {
	date: string;
	/** Problems already reported, so each digest only lists new ones. */
	decays: string[];
	unindexed: string[];
}

export function digestText(domain: string, totals: Kpis | null, data: OpportunityData, previous: Sent | null, summaries: string[] = []) {
	const decays = data.pages.filter((p) => p.status === "Decaying");
	const unindexed = data.posts.filter((p) => p.data.index && !p.data.index.indexed);
	const newDecays = decays.filter((p) => !previous?.decays.includes(p.path));
	const newUnindexed = unindexed.filter((p) => !previous?.unindexed.includes(p.id));
	const diff = (now: number, before: number) => (before ? ` (${now >= before ? "+" : ""}${Math.round(((now - before) / before) * 100)}%)` : "");
	const lines = [`SEO digest for ${domain || "your site"}`, ""];
	if (totals) {
		const { current: c, previous: p } = totals;
		lines.push(
			"Last 28 days vs the 28 before",
			`Clicks: ${number(c.clicks)}${diff(c.clicks, p.clicks)}`,
			`Impressions: ${number(c.impressions)}${diff(c.impressions, p.impressions)}`,
			`CTR: ${percent(c.ctr)} (was ${percent(p.ctr)})`,
			`Average position: ${position(c.position)} (was ${position(p.position)})`,
			"",
		);
	} else lines.push(...(summaries.length ? summaries : ["No Search Console data yet."]), "");
	const section = (title: string, items: string[]) => lines.push(title, ...(items.length ? items : ["None."]), "");
	const top = topOpportunities(findOpportunities(data), null, 5);
	section("Top opportunities", top.map((o, i) => `${i + 1}. ${RULES[o.rule].title}: ${o.subject} — ${o.detail}${o.gain ? ` (+${number(o.gain)} clicks a month)` : ""}`));
	section("New decaying pages", newDecays.slice(0, 10).map((p) => `- ${p.url} (${p.change}%)`));
	section("New index problems", newUnindexed.slice(0, 10).map((p) => `- ${p.data.url}: ${p.data.index!.coverage}`));
	return {
		text: lines.join("\n").trim(),
		sent: { date: now().slice(0, 10), decays: decays.map((p) => p.path), unindexed: unindexed.map((p) => p.id) } satisfies Sent,
	};
}

async function deliver(ctx: PluginContext, s: Settings, subject: string, text: string): Promise<void> {
	if (s.mailflareUrl && s.mailflareKey) {
		await requestJson(ctx, "Mailflare", `${s.mailflareUrl}/api/v1/send`, {
			method: "POST",
			headers: { Authorization: `Bearer ${s.mailflareKey}`, "Content-Type": "application/json" },
			body: JSON.stringify({ from: s.mailflareFrom, mailboxId: s.mailflareMailboxId, to: s.digestTo, subject, text }),
		});
		return;
	}
	if (!ctx.email) {
		throw new ServiceError("Digest", "add the Mailflare URL and API key in Settings");
	}
	await ctx.email.send({ to: s.digestTo, subject, text });
}

/** Sends when today is the chosen weekday and nothing went out today. `force` sends now. */
export async function runDigest(ctx: PluginContext, force = false): Promise<string> {
	const s = await loadSettings(ctx);
	if (!s.digestTo) return (await ctx.kv.get("strapi:weekly")) ? "Weekly report available in Settings." : "Add a digest recipient in Settings";
	const today = new Date();
	const previous = await ctx.kv.get<Sent>(SENT_KEY);
	if (!force && (s.digestDay !== today.getUTCDay() || previous?.date === now().slice(0, 10))) return "No digest due";
	const [data, daily] = await Promise.all([loadOpportunityData(ctx, s), ctx.kv.get<DailyTotal[]>(DAILY_KEY)]);
	const { text, sent } = digestText(s.targetDomain, kpis(daily ?? []), data, previous);
	await deliver(ctx, s, `SEO digest: ${s.targetDomain || "your site"}`, text);
	await ctx.kv.set(SENT_KEY, sent);
	return `Digest sent to ${s.digestTo}`;
}
