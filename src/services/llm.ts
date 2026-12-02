/** One structured (JSON) completion, from Anthropic or any OpenAI-compatible endpoint. */
import type { PluginContext } from "emdash";
import { requestJson, ServiceError } from "../lib/http";
import { PROVIDERS } from "../lib/providers";
import type { Settings } from "../types";
import { checkBudget, recordSpend } from "./budget";

export interface Prompt {
	system: string;
	user: string;
	schema: Record<string, unknown>;
	maxTokens: number;
	/** Overrides the default model. */
	model?: string;
}

/** Structured output requires every property listed and no extras. */
export const object = (properties: Record<string, unknown>) => ({
	type: "object",
	properties,
	required: Object.keys(properties),
	additionalProperties: false,
});
export const array = (items: unknown) => ({ type: "array", items });
export const string = { type: "string" };
export const integer = { type: "integer" };

const TIMEOUT = { timeoutMs: 25_000 };

/** Models without strict output may wrap the object in a code fence or a sentence. */
function parseJson<T>(service: string, text: string): T {
	const start = text.indexOf("{");
	const end = text.lastIndexOf("}");
	try {
		return JSON.parse(start >= 0 && end > start ? text.slice(start, end + 1) : text) as T;
	} catch {
		throw new ServiceError(service, "model did not return valid JSON");
	}
}

async function anthropic<T>(ctx: PluginContext, s: Settings, prompt: Prompt): Promise<T> {
	// Models that accept server-side refusal fallbacks.
	const fallbacks = /^claude-(opus-5|sonnet-5-5|fable-5)/.test(s.llmModel);
	const body = await requestJson<{
		stop_reason: string;
		content: { type: string; text?: string }[];
		usage?: { input_tokens?: number; output_tokens?: number };
	}>(
		ctx,
		"Anthropic",
		`${s.llmBaseUrl}/messages`,
		{
			method: "POST",
			headers: {
				"x-api-key": s.llmApiKey,
				"anthropic-version": "2023-06-01",
				"content-type": "application/json",
				...(fallbacks ? { "anthropic-beta": "server-side-fallback-2026-07-01" } : {}),
			},
			body: JSON.stringify({
				model: s.llmModel,
				max_tokens: prompt.maxTokens,
				system: prompt.system,
				messages: [{ role: "user", content: prompt.user }],
				// Low effort keeps each call inside the request time limit.
				output_config: { effort: "low", format: { type: "json_schema", schema: prompt.schema } },
				...(fallbacks ? { fallbacks: "default" } : {}),
			}),
		},
		TIMEOUT,
	);
	await recordSpend(ctx, { tokens: (body.usage?.input_tokens ?? 0) + (body.usage?.output_tokens ?? 0) });
	if (body.stop_reason === "refusal") throw new ServiceError("Anthropic", "the model declined this request");
	if (body.stop_reason === "max_tokens") throw new ServiceError("Anthropic", "response hit the token limit");
	return parseJson<T>("Anthropic", body.content.filter((b) => b.type === "text").map((b) => b.text).join(""));
}

/** OpenAI, OpenRouter and custom endpoints share the chat completions API. */
async function compatible<T>(ctx: PluginContext, s: Settings, prompt: Prompt): Promise<T> {
	const service = PROVIDERS[s.llmProvider].label;
	const openai = s.llmProvider === "openai";
	// OpenAI always supports strict schemas.
	const mode = openai ? "schema" : s.llmJsonMode;
	const system =
		mode === "schema"
			? prompt.system
			: `${prompt.system}\nReply with only a JSON object that matches this JSON schema:\n${JSON.stringify(prompt.schema)}`;
	const body = await requestJson<{
		choices?: { finish_reason: string; message: { content: string | null; refusal?: string | null } }[];
		usage?: { total_tokens?: number };
		error?: { message?: string };
	}>(
		ctx,
		service,
		`${s.llmBaseUrl}/chat/completions`,
		{
			method: "POST",
			headers: { Authorization: `Bearer ${s.llmApiKey}`, "Content-Type": "application/json" },
			body: JSON.stringify({
				model: s.llmModel,
				// Newer OpenAI models reject max_tokens; most compatible servers only know it.
				[openai ? "max_completion_tokens" : "max_tokens"]: prompt.maxTokens,
				messages: [
					{ role: "system", content: system },
					{ role: "user", content: prompt.user },
				],
				...(mode === "schema"
					? { response_format: { type: "json_schema", json_schema: { name: "result", strict: true, schema: prompt.schema } } }
					: mode === "object"
						? { response_format: { type: "json_object" } }
						: {}),
			}),
		},
		TIMEOUT,
	);
	await recordSpend(ctx, { tokens: body.usage?.total_tokens });
	const choice = body.choices?.[0];
	if (!choice?.message.content) {
		throw new ServiceError(service, choice?.message.refusal ?? body.error?.message ?? "empty response");
	}
	if (choice.finish_reason === "length") throw new ServiceError(service, "response hit the token limit");
	return parseJson<T>(service, choice.message.content);
}

export async function complete<T>(ctx: PluginContext, s: Settings, prompt: Prompt): Promise<T> {
	if (!s.llmApiKey) throw new ServiceError("LLM", "add the API key in Settings");
	if (!s.llmBaseUrl.startsWith("https://")) throw new ServiceError("LLM", "add an https:// endpoint URL in Settings");
	if (!s.llmModel) throw new ServiceError("LLM", "add a model name in Settings");
	await checkBudget(ctx, s, "tokens");
	const settings = prompt.model ? { ...s, llmModel: prompt.model } : s;
	return s.llmProvider === "anthropic" ? anthropic<T>(ctx, settings, prompt) : compatible<T>(ctx, settings, prompt);
}
