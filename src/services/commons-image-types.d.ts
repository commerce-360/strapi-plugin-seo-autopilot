export interface CommonsFileInfo {
	url?: string;
	thumburl?: string;
	mime?: string;
	extmetadata?: Record<string, { value?: string }>;
}

export interface CommonsPage {
	pageid: number;
	title: string;
	index?: number;
	imageinfo?: CommonsFileInfo[];
}

export interface CommonsResponse {
	query?: { pages?: CommonsPage[] };
	error?: { info?: string };
}
