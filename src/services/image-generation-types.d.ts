export interface GeneratedAsset {
	mediaId: string;
	url: string;
}

export type ImageGenerationState =
	| { status: "generating"; until: number }
	| { status: "ready"; asset: GeneratedAsset };
