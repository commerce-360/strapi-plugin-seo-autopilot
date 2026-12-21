/** Calls each configured API once with a free request, and reports what is missing. */
import type { PluginContext } from "emdash";
import { errorMessage, ServiceError } from "../lib/http";
import { loadSettings } from "../lib/settings";
import type { Settings } from "../types";
import { hasTregToken, tregCheck } from "./treg";
import { cruxVitals, ga4LandingPages, googleToken, searchAnalytics, daysAgo } from "./google";
import { complete, object } from "./llm";

export interface Check {
	name: string;
	state: "ok" | "failed" | "off";
	message: string;
}

/** What to do about a refused Google request. */
function advice(error: unknown, permission: string): string {
	const text = errorMessage(error);
	if (error instanceof ServiceError && (error.status === 401 || error.status === 403)) return `${permission} (${text})`;
	return text;
}

async function check(name: string, ready: boolean, needs: string, permission: string, run: () => Promise<string>): Promise<Check> {
	if (!ready) return { name, state: "off", message: needs };
	try {
		return { name, state: "ok", message: await run() };
	} catch (error) {
		return { name, state: "failed", message: advice(error, permission).slice(0, 400) };
	}
}

/** A tiny completion with each model: proves the endpoint, key, model name and JSON mode. */
async function llm(ctx: PluginContext, s: Settings): Promise<string> {
	const models = [...new Set([s.llmModel, s.writerModel])];
	for (const model of models) {
		const reply = await complete<{ ok?: unknown }>(ctx, s, {
			model,
			system: "You answer connection tests.",
			user: 'Reply with {"ok": true}.',
			maxTokens: 1000,
			schema: object({ ok: { type: "boolean" } }),
		});
		if (typeof reply.ok !== "boolean") throw new Error(`${model} did not follow the JSON format. Try another structured output mode.`);
	}
	return `${models.join(" and ")} answered`;
}

/** Checks behind each Settings card. */
const GROUPS: Record<string, string[]> = {
	Treg: ["Treg"],
	"AI Provider": ["AI Provider"],
	Google: ["Search Console", "GA4", "CrUX / PageSpeed"],
};

/** `group` limits the run to one Settings card; empty checks everything. */
export async function checkSetup(ctx: PluginContext, group = ""): Promise<Check[]> {
	const wanted = GROUPS[group];
	const s = await loadSettings(ctx);
	let token: Promise<string> | undefined;
	const google = () => (token ??= googleToken(ctx, s));
	const run = (...args: Parameters<typeof check>) => (!wanted || wanted.includes(args[0]) ? check(...args) : null);
	const checks = [
		run(
			"Treg",
			hasTregToken(s),
			"Add the Treg token",
			"Check the Treg token",
			async () => {
				await tregCheck(ctx, s);
				return "Treg token accepted";
			},
		),
		run("AI Provider", Boolean(s.llmApiKey), "Add the API key", "Check the API key", () => llm(ctx, s)),
		run(
			"Search Console",
			Boolean((s.gscServiceAccount && s.gscSiteUrl) || s.reportDate),
			"Add the service account JSON and property",
			"Enable the Search Console API and add the service account email as a user of the property",
			async () => {
				if ((!s.gscServiceAccount || !s.gscSiteUrl) && s.reportDate) return "Google report received from the search worker on " + s.reportDate.slice(0,10);
				await searchAnalytics(ctx, s, await google(), { startDate: daysAgo(5), endDate: daysAgo(3), dimensions: ["date"] });
				return "Property is readable";
			},
		),
		run(
			"GA4",
			Boolean(s.analyticsDate || (s.gscServiceAccount && s.ga4PropertyId)),
			"Optional: add the GA4 property ID",
			"Enable the Google Analytics Data API and add the service account email as a Viewer of the property",
			async () => {
				if(s.analyticsDate && !(s.gscServiceAccount && s.ga4PropertyId)) return "Analytics report received on "+s.analyticsDate.slice(0,10);
				await ga4LandingPages(ctx, s, await google(), 1);
				return "Property is readable";
			},
		),
		run(
			"CrUX / PageSpeed",
			Boolean(s.pagespeedKey || s.speedWorkerDate),
			"Optional: add an API key",
			"Enable the Chrome UX Report API and PageSpeed Insights API for this key",
			async () => {
				if(!s.pagespeedKey && s.speedWorkerDate) return "Worker configured on "+s.speedWorkerDate.slice(0,10)+". Use Audit to request a measurement.";
				await cruxVitals(ctx, s, `https://${s.targetDomain || "web.dev"}/`);
				return "CrUX key accepted. PageSpeed is checked on the first speed run.";
			},
		),
		run("Digest", Boolean(s.digestTo), "Optional: add a recipient", "", async () => {
			if (s.mailflareUrl && s.mailflareKey) return "Sends through Mailflare";
			if (!ctx.email) throw new Error("Add the Mailflare URL, API key, sender address and mailbox ID");
			return "Sends through the site's mailer";
		}),
	];
	return (await Promise.all(checks)).filter((result) => result !== null);
}
