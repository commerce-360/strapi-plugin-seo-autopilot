import type { CollectionSchemaInfo, PluginContentItem } from "emdash";

const hasText = (value: unknown) => typeof value === "string" && value.trim().length > 0;

function hasImageReference(value: unknown): boolean {
	if (hasText(value)) return true;
	if (!value || typeof value !== "object") return false;
	const image = value as Record<string, unknown>;
	return [image.src, image.url, image._ref, image.id].some(hasText) || (
		!!image.asset && typeof image.asset === "object" &&
		[Reflect.get(image.asset, "_ref"), Reflect.get(image.asset, "url")].some(hasText)
	);
}

export function draftHasImage(entry: PluginContentItem, schema: CollectionSchemaInfo, body: unknown): boolean {
	if (schema.fields.some((field) => field.type === "image" && hasImageReference(entry.data[field.slug]))) return true;
	if (typeof body === "string") return /!\[[^\]\r\n]*\]\(\s*(?:<[^>\r\n]+>|[^)\s]+)(?:[ \t]+["'][^\r\n]*["'])?[ \t]*\)/.test(body);
	return Array.isArray(body) && body.some((block) => block?._type === "image" && hasImageReference(block));
}
