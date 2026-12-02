/** Metadata shared by the build-time descriptor and the runtime plugin. */
export const ID = "emdash-plugin-seo-autopilot";
export const NAME = "SEO Autopilot";
export const DESCRIPTION = "SEO and AI answer visibility: keywords, competitors, opportunities, site audit and AI drafting.";
export const VERSION = "0.4.0";

export const CAPABILITIES = [
	"content:read",
	"content:write",
	"schema:read",
	"admin.editor-draft:read",
	"admin.editor-draft:patch",
	// Any public host, so a custom OpenAI-compatible endpoint can be set in Settings.
	"network:request:unrestricted",
	// Disabled for now: "email:send" would let the digest use the site's mailer.
] as const;

export const STORAGE = {
	tracked: { indexes: ["tracking", "lastCheckedAt", "inspectedAt", "taskId", "createdAt", ["tracking", "lastCheckedAt"]] },
	research: { indexes: ["createdAt"] },
	jobs: { indexes: ["status", "updatedAt", "createdAt", ["status", "updatedAt"]] },
	proposals: { indexes: ["createdAt"] },
	guidelines: { indexes: ["createdAt"] },
	pages: { indexes: ["clicks", "impressions"] },
	queries: { indexes: ["clicks", "impressions"] },
	issues: { indexes: ["level", "firstSeen"] },
	spend: { indexes: ["month"] },
	keywords: { indexes: ["volume", "updatedAt"] },
};

/**
 * One sidebar link. The other pages are reached through the bar on top of each page, which lists
 * the keys of `pages` in src/admin.
 */
export const PAGES = [{ path: "/dashboard", label: NAME, icon: "chart-line" }];

/** Declaring a field as "secret" makes the host encrypt it (needs EMDASH_ENCRYPTION_KEY). */
export const SETTINGS_SCHEMA = {
	dataforseoVia: {
		type: "select",
		label: "DataForSEO connection",
		options: [
			{ value: "direct", label: "DataForSEO account" },
			{ value: "treg", label: "Treg" },
		],
		default: "direct",
	},
	tregToken: { type: "secret", label: "Treg token" },
	dataforseoLogin: { type: "secret", label: "DataForSEO login" },
	dataforseoPassword: { type: "secret", label: "DataForSEO API password" },
	llmApiKey: { type: "secret", label: "AI API key" },
	gscServiceAccount: { type: "secret", label: "Google service account JSON" },
	pagespeedKey: { type: "secret", label: "PageSpeed / CrUX API key" },
	mailflareKey: { type: "secret", label: "Mailflare API key" },
	llmProvider: {
		type: "select",
		label: "AI provider",
		options: [
			{ value: "anthropic", label: "Anthropic" },
			{ value: "openai", label: "OpenAI" },
			{ value: "openrouter", label: "OpenRouter" },
			{ value: "custom", label: "OpenAI-compatible" },
		],
		default: "anthropic",
	},
	llmBaseUrl: { type: "string", label: "AI endpoint URL" },
	llmJsonMode: { type: "string", label: "AI structured output mode", default: "schema" },
	llmModel: { type: "string", label: "Model" },
	locationCode: { type: "number", label: "Location code", default: 2840 },
	languageCode: { type: "string", label: "Language code", default: "en" },
	draftCollection: { type: "string", label: "Draft collection", default: "blog" },
	trackedCollections: { type: "string", label: "Tracked collections", default: "blog" },
	gscSiteUrl: { type: "string", label: "Search Console property" },
	writerModel: { type: "string", label: "Section writing model" },
	ga4PropertyId: { type: "string", label: "GA4 property ID" },
	budgetUsd: { type: "number", label: "Monthly DataForSEO cap (USD)", default: 0 },
	budgetTokens: { type: "number", label: "Monthly LLM token cap", default: 0 },
	digestTo: { type: "string", label: "Digest recipient" },
	digestDay: { type: "number", label: "Digest weekday", default: -1 },
	mailflareUrl: { type: "string", label: "Mailflare URL" },
	mailflareFrom: { type: "string", label: "Digest sender address" },
	mailflareMailboxId: { type: "string", label: "Mailflare mailbox ID" },
	brandTerms: { type: "string", label: "Brand and product terms" },
	backlinks: {
		type: "select",
		label: "Backlinks",
		options: [
			{ value: "off", label: "Off" },
			{ value: "on", label: "On" },
		],
		default: "off",
	},
	keywordLimit: { type: "number", label: "Ranked keywords per refresh", default: 1000 },
} as const;

/** Editor draft access needs an explicit collection list. Edit it to match your site. */
const DRAFT_FIELDS = ["title", "description", "excerpt", "body", "content"];
export const EDITOR_PANELS = [
	{
		id: "seo-autopilot",
		title: NAME,
		route: "editor-panel",
		collections: ["blog", "posts"],
		draft: { read: { fields: DRAFT_FIELDS }, patch: { fields: DRAFT_FIELDS } },
	},
];
