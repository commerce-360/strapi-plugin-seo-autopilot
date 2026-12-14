import type { Settings } from "../types";
import type { ImageProvider, ImageSettings } from "./image-provider-types";
import { PROVIDERS } from "./providers";

export const IMAGE_GENERATION_KEY = "imageGeneration";
export const IMAGE_PROVIDERS = {
	off: "Off",
	openai: "OpenAI",
	openrouter: "OpenRouter",
	custom: "OpenAI-compatible",
} satisfies Record<ImageProvider, string>;

export function imageProvider(value: string): ImageProvider {
	return Object.hasOwn(IMAGE_PROVIDERS, value) ? value as ImageProvider : "off";
}

export function imageApiBase(value: string): string {
	try {
		const url = new URL(value);
		if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) return "";
		return url.href.replace(/\/+$/, "").replace(/\/images\/(?:generations|edits)$/, "");
	} catch {
		return "";
	}
}

export function imageEndpoint(provider: ImageProvider, baseUrl: string, settings: Pick<Settings, "llmProvider" | "llmBaseUrl">): string {
	if (provider === "off") return "";
	if (provider !== "custom") return PROVIDERS[provider].baseUrl;
	return imageApiBase(baseUrl || (settings.llmProvider === "custom" ? settings.llmBaseUrl : ""));
}

export function canReuseTextKey(provider: ImageProvider, endpoint: string, settings: Pick<Settings, "llmProvider" | "llmBaseUrl">): boolean {
	return Boolean(endpoint && provider === settings.llmProvider && endpoint === imageApiBase(settings.llmBaseUrl));
}

export function readImageSettings(value: unknown, text: Pick<Settings, "llmProvider" | "llmBaseUrl">): ImageSettings {
	const defaults: ImageSettings = { imageProvider: "off", imageBaseUrl: "", imageModel: "", imageApiKey: "" };
	if (typeof value !== "string" || !value) return defaults;
	try {
		const stored = JSON.parse(value);
		const provider = imageProvider(typeof stored.provider === "string" ? stored.provider : "");
		const baseUrl = typeof stored.baseUrl === "string" ? imageApiBase(stored.baseUrl) : "";
		const endpoint = imageEndpoint(provider, baseUrl, text);
		return {
			imageProvider: provider,
			imageBaseUrl: baseUrl,
			imageModel: typeof stored.model === "string" ? stored.model : "",
			imageApiKey: endpoint && endpoint === stored.keyEndpoint && typeof stored.key === "string" ? stored.key : "",
		};
	} catch {
		return defaults;
	}
}
