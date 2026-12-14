import type { DraftImagePlaceholder } from "./draft-image-types";

const MARKER = /^\[Insert image (visual-\d+): ([^\]\r\n]+)\]$/;

export const imageMarker = (block: DraftImagePlaceholder) => `[Insert image ${block.id}: ${block.text}]`;

export function readImageMarkers(text: string): DraftImagePlaceholder[] {
	return text.split(/\r?\n/).flatMap((line) => {
		const match = MARKER.exec(line.trim());
		return match ? [{ type: "image-placeholder", id: match[1]!, text: match[2]! }] : [];
	});
}
