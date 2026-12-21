import type { PluginContext } from "emdash";
import type { Vitals } from "../services/google";

export interface ProviderReport {
	observedAt: string;
	speedConnected: boolean;
	failedSpeed?: boolean;
	speed?: { url: string; observedAt: string; vitals: Vitals };
	analyticsStatus: string;
	analyticsAt?: string;
	analytics?: {
		property: string;
		daily: { date: string; views: number }[];
		landings: { path: string; sessions: number; engagementRate: number; keyEvents: number }[];
	};
}

export interface ProviderFeed {
	loadProviders?: () => Promise<ProviderReport | null>;
	requestSpeed?: (url: string) => Promise<string>;
}
export function providerFeed(ctx: PluginContext) {
	return ctx as PluginContext & ProviderFeed;
}
