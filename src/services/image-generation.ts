import type { PluginContext } from "emdash";
import { canReuseTextKey, IMAGE_GENERATION_KEY, imageApiBase, imageEndpoint, imageProvider } from "../lib/image-providers";
import { errorMessage, requestJson } from "../lib/http";
import { loadSettings } from "../lib/settings";
import { hashId } from "../lib/store";
import type { Settings } from "../types";
import type { GeneratedAsset, ImageGenerationState } from "./image-generation-types";

const MAX_BASE64 = 10_000_000;

export async function saveImageGenerationSettings(ctx: PluginContext, values: Record<string, unknown>): Promise<void> {
	const settings = await loadSettings(ctx);
	const provider = imageProvider(typeof values.imageProvider === "string" ? values.imageProvider : "");
	const inputUrl = typeof values.imageBaseUrl === "string" ? values.imageBaseUrl.trim() : "";
	const baseUrl = provider === "custom" ? imageApiBase(inputUrl) : "";
	const model = typeof values.imageModel === "string" ? values.imageModel.trim().slice(0, 200) : "";
	const endpoint = imageEndpoint(provider, baseUrl, settings);
	const previous = imageEndpoint(settings.imageProvider, settings.imageBaseUrl, settings);
	const same = provider === settings.imageProvider && endpoint === previous;
	const typedKey = typeof values.imageApiKey === "string" ? values.imageApiKey.trim() : "";
	const key = provider === "off" ? "" : typedKey || (same ? settings.imageApiKey : "");
	if (provider !== "off") {
		if ((provider === "custom" && inputUrl && !baseUrl) || !endpoint) throw new Error("Enter a valid HTTPS image API URL");
		if (!model) throw new Error("Enter the image model name");
		if (!key && !(settings.llmApiKey && canReuseTextKey(provider, endpoint, settings))) throw new Error("Enter an image API key for this provider");
	}
	await ctx.settings.set(IMAGE_GENERATION_KEY, JSON.stringify({ provider, baseUrl, model, key, keyEndpoint: endpoint }));
}

function imageFile(base64: string): { bytes: Uint8Array<ArrayBuffer>; mime: string; extension: string } {
	if (base64.length > MAX_BASE64) throw new Error("The generated image is too large to save");
	const decoded = atob(base64);
	const bytes = Uint8Array.from(decoded, (character) => character.charCodeAt(0));
	if (decoded.startsWith("\x89PNG\r\n\x1a\n")) return { bytes, mime: "image/png", extension: "png" };
	if (decoded.startsWith("\xff\xd8\xff")) return { bytes, mime: "image/jpeg", extension: "jpg" };
	if (decoded.startsWith("RIFF") && decoded.slice(8, 12) === "WEBP") return { bytes, mime: "image/webp", extension: "webp" };
	throw new Error("The provider did not return a supported PNG, JPEG, or WebP image");
}

export function imageGenerationReady(settings: Settings): boolean {
	const endpoint = imageEndpoint(settings.imageProvider, settings.imageBaseUrl, settings);
	return Boolean(endpoint && settings.imageModel && (
		settings.imageApiKey || (settings.llmApiKey && canReuseTextKey(settings.imageProvider, endpoint, settings))
	));
}

export async function generateDraftImage(ctx: PluginContext, settings: Settings, draft: string, marker: string, prompt: string): Promise<GeneratedAsset> {
	const { imageProvider: provider, imageBaseUrl, imageModel } = settings;
	const endpoint = imageEndpoint(provider, imageBaseUrl, settings);
	const apiKey = settings.imageApiKey || (canReuseTextKey(provider, endpoint, settings) ? settings.llmApiKey : "");
	if (!endpoint || !imageModel || !apiKey) throw new Error("Configure image generation in AI Settings first");
	if (!ctx.media?.upload) throw new Error("Image generation needs Media Library upload access");
	const fetchKey = `generated-image:${hashId(JSON.stringify([draft, marker, prompt, provider, endpoint, imageModel]))}`;
	const current = await ctx.kv.getVersioned<ImageGenerationState>(fetchKey);
	if (current?.value.status === "ready") return current.value.asset;
	if (current?.value.status === "generating" && current.value.until > Date.now()) throw new Error("An image is already being generated for this placeholder");
	const claim = await ctx.kv.compareAndSet(fetchKey, current?.revision ?? null, { status: "generating", until: Date.now() + 180_000 } satisfies ImageGenerationState);
	if (!claim.applied) throw new Error("An image is already being generated for this placeholder");
	try {
		const response = await requestJson<{ data?: { b64_json?: string }[] }>(ctx, "Image generation", `${endpoint}${provider === "openrouter" ? "/images" : "/images/generations"}`, {
			method: "POST",
			redirect: "error",
			headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
			body: JSON.stringify({ model: imageModel, prompt }),
		}, { timeoutMs: 100_000 });
		const base64 = response.data?.[0]?.b64_json;
		if (typeof base64 !== "string" || !base64) throw new Error("The provider did not return inline image data");
		const { bytes, mime, extension } = imageFile(base64);
		const { mediaId, url } = await ctx.media.upload(`draft-${marker}.${extension}`, mime, bytes.buffer);
		const asset = { mediaId, url };
		await ctx.kv.set(fetchKey, { status: "ready", asset } satisfies ImageGenerationState);
		return asset;
	} catch (error) {
		await ctx.kv.set(fetchKey, { status: "generating", until: 0 } satisfies ImageGenerationState);
		throw new Error(errorMessage(error).replaceAll(apiKey, "[redacted]"));
	}
}
