export interface DraftImagePlaceholder {
	type: "image-placeholder";
	id: string;
	text: string;
}

export interface DraftImage {
	title: string;
	src: string;
	mediaId?: string;
	sourceUrl?: string;
	author?: string;
	license?: string;
	licenseUrl?: string;
}

export interface CommonsImage extends DraftImage {
	pageId: number;
	sourceUrl: string;
	author: string;
	license: string;
	licenseUrl: string;
}

export interface DraftImageSearch {
	id: string;
	query: string;
	provider: "commons" | "treg";
	images: { id: string; image: DraftImage }[];
}

export interface TregImageSearchCache {
	token: string;
	expiresAt: number;
	images: DraftImage[];
}
