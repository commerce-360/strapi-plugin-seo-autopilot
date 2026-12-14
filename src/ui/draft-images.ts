import type { Block } from "@emdash-cms/blocks/server";
import type { DraftImageSearch } from "../lib/draft-image-types";
import { readImageMarkers } from "../lib/draft-image-markers";
import { context } from "./blocks";

export function draftImageControls(text: string, canGenerate: boolean, search?: DraftImageSearch): Block[] {
	const placeholders = readImageMarkers(text).slice(0, 2);
	if (!placeholders.length) return [];
	const blocks: Block[] = [{ type: "header", text: "Draft images" }];
	for (const { id, text: description } of placeholders) {
		const result = search?.id === id ? search : undefined;
		blocks.push(context(description), {
			type: "form",
			block_id: `find-${id}`,
			fields: [
				{ type: "text_input", action_id: "image_query", label: "Image search", initial_value: result?.query ?? description },
				{
					type: "select", action_id: "image_search_provider", label: "Search provider", initial_value: result?.provider ?? "commons",
					options: [{ label: "Wikimedia Commons", value: "commons" }, { label: "Treg (billed)", value: "treg" }],
				},
			],
			submit: { label: "Search images", action_id: `search_image_${id}` },
		});
		if (canGenerate) blocks.push({ type: "actions", elements: [{
			type: "button", action_id: "generate_draft_image", label: "Generate image", value: id,
			confirm: { title: "Generate an image?", text: "The placeholder prompt will be sent to your image provider. This may use paid credits.", confirm: "Generate", deny: "Cancel" },
		}] });
		if (!result) continue;
		if (!result.images.length) blocks.push(context("No images found. Try a shorter search."));
		if (result.provider === "treg" && result.images.length) blocks.push(context("Check the source for permission to reuse the image."));
		for (const { id: imageId, image } of result.images) {
			blocks.push(
				{ type: "image", url: image.src, alt: image.title },
				context([image.title, image.author, image.license].filter(Boolean).join(" · ")),
				{
					type: "actions",
					elements: [
						{
							type: "button", action_id: "insert_draft_image", label: "Use image", value: `${id}:${result.provider}:${imageId}`,
							...(result.provider === "treg" ? { confirm: {
								title: "Use this image?", text: "Confirm you have permission to use the image on your site.", confirm: "Use image", deny: "Cancel",
							} } : {}),
						},
						...(image.sourceUrl ? [{ type: "link" as const, label: "Image source", target: { kind: "external" as const, url: image.sourceUrl } }] : []),
					],
				},
			);
		}
	}
	return blocks;
}
