// Only these credential groups can be linked. Properties, recipients and budgets stay local.
export const providers = {
	treg: { name: "Treg", keys: ["tregToken"] },
	google: { name: "Google service account", keys: ["gscServiceAccount"] },
	speed: { name: "PageSpeed key", keys: ["pagespeedKey"] },
	writing: {
		name: "Writing provider",
		keys: ["llmApiKey", "llmProvider", "llmModel", "writerModel", "llmBaseUrl", "llmJsonMode"],
	},
	mail: { name: "Mailflare", keys: ["mailflareKey", "mailflareUrl", "mailflareFrom", "mailflareMailboxId"] },
} as const;
export type Provider = keyof typeof providers;
export const groups = Object.keys(providers) as Provider[];
