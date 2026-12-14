import { toPortableText } from "./blocks";
import { imageMarker } from "./draft-image-markers";
import type { DraftImage, DraftImagePlaceholder } from "./draft-image-types";

export function replaceDraftImage(body: unknown, placeholder: DraftImagePlaceholder, image: DraftImage): unknown {
	const marker = imageMarker(placeholder);
	const alt = image.title.replace(/[\\\[\]]/g, "") || "Illustration";
	const source = image.sourceUrl?.replaceAll("(", "%28").replaceAll(")", "%29");
	const license = image.licenseUrl ? `[${image.license}](${image.licenseUrl})` : image.license;
	const credit = source ? `[Image source](${source})${image.author ? ` by ${image.author}` : ""}${license ? ` · ${license}` : ""}` : "";
	if (typeof body === "string") {
		const lines = body.split("\n");
		const matches = lines.flatMap((line, index) => line.trim() === marker ? [index] : []);
		if (matches.length !== 1) return null;
		const src = image.src.replaceAll("(", "%28").replaceAll(")", "%29");
		return lines.with(matches[0]!, credit ? `![${alt}](${src})\n\n${credit}` : `![${alt}](${src})`).join("\n");
	}
	if (!Array.isArray(body)) return null;
	const matches = body.flatMap((block, index) => {
		if (!block || block._type !== "block" || block.style !== "normal" || block.listItem || !Array.isArray(block.children)) return [];
		const text = block.children.map((child: { text?: string } | null) => child?.text ?? "").join("");
		return text.trim() === marker ? [index] : [];
	});
	if (matches.length !== 1) return null;
	const index = matches[0]!;
	const block = {
		_type: "image",
		_key: body[index]._key,
		asset: { _ref: image.mediaId || image.src, url: image.src, ...(image.mediaId ? {} : { provider: "external" }) },
		alt,
	};
	const credits = credit ? toPortableText([{ type: "paragraph", text: credit }]) : [];
	return [...body.slice(0, index), block, ...credits, ...body.slice(index + 1)];
}
