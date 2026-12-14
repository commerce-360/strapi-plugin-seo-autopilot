export type ImageProvider = "off" | "openai" | "openrouter" | "custom";

export interface ImageSettings {
	imageProvider: ImageProvider;
	imageBaseUrl: string;
	imageModel: string;
	imageApiKey: string;
}
