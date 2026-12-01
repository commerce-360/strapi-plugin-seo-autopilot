/** AI provider presets, shared by the server and the Settings page. */
export type Provider = "anthropic" | "openai" | "openrouter" | "custom";

/** How an OpenAI-compatible endpoint is asked for JSON. */
export type JsonMode = "schema" | "object" | "prompt";

interface Preset {
	label: string;
	/** Without a trailing slash. Empty for a custom endpoint. */
	baseUrl: string;
	/** Briefs and analysis. */
	model: string;
	/** Section writing. */
	writerModel: string;
}

export const PROVIDERS: Record<Provider, Preset> = {
	anthropic: { label: "Anthropic", baseUrl: "https://api.anthropic.com/v1", model: "claude-opus-5-5", writerModel: "claude-sonnet-5-5" },
	openai: { label: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4.1-mini", writerModel: "gpt-4.1-mini" },
	openrouter: { label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", model: "openai/gpt-4.1-mini", writerModel: "openai/gpt-4.1-mini" },
	custom: { label: "OpenAI-compatible", baseUrl: "", model: "", writerModel: "" },
};

export const JSON_MODES: Record<JsonMode, string> = {
	schema: "JSON schema (strict)",
	object: "JSON object",
	prompt: "Prompt only",
};

export const isProvider = (value: string): value is Provider => Object.hasOwn(PROVIDERS, value);
