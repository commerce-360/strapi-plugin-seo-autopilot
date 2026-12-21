import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { Core } from "@strapi/strapi";
import type { PluginContext } from "emdash";
import type { Knex } from "knex";
import { SETTINGS_SCHEMA } from "../../src/manifest";
import { collection, storage } from "./store";
import { documents } from "./content";
import { siteFor, type Site, type Config } from "./config";

function encryptionKey(key?: string) {
	if (!key || !/^[a-fA-F0-9]{64}$/.test(key))
		throw new Error("Configure a 32-byte hex encryption key before saving credentials.");
	return Buffer.from(key, "hex");
}

export function settingsFor(db: Knex, id: string, config: Config) {
	const site = siteFor(config, id);
	const keys = Object.keys(site.collections);
	const defaults = {
		...site.defaults,
		trackedCollections: keys.join(","),
		draftCollection: keys.find((k) => site.collections[k].drafts) || keys[0],
	};
	const store = collection(db, id, "settings");
	const secret = (key: string) => SETTINGS_SCHEMA[key as keyof typeof SETTINGS_SCHEMA]?.type === "secret";
	function decrypt(key: string, value: any) {
		if (!secret(key)) return value;
		const decipher = createDecipheriv(
			"aes-256-gcm",
			encryptionKey(config.encryptionKey),
			Buffer.from(value.iv, "base64"),
		);
		decipher.setAAD(Buffer.from(JSON.stringify([id, key])));
		decipher.setAuthTag(Buffer.from(value.tag, "base64"));
		return JSON.parse(
			Buffer.concat([decipher.update(Buffer.from(value.data, "base64")), decipher.final()]).toString(),
		);
	}
	async function list() {
		const { items } = await store.query();
		const saved = Object.fromEntries(items.map((r) => [r.id, decrypt(r.id, r.data)]));
		return Object.entries({ ...defaults, ...saved, ...site.settings }).map(([key, value]) => ({
			key,
			value,
		}));
	}
	return {
		list,
		async get(key: string) {
			return (await list()).find((item) => item.key === key)?.value;
		},
		async set(key: string, value: unknown) {
			if (!Object.hasOwn(SETTINGS_SCHEMA, key)) throw new Error("Unknown setting");
			if (Object.hasOwn(site.settings ?? {}, key)) {
				if (value === site.settings?.[key]) return;
				throw new Error(key + " is managed by the host");
			}
			if (key === "trackedCollections" || key === "draftCollection") {
				const aliases = String(value)
					.split(",")
					.map((v) => v.trim())
					.filter(Boolean);
				if (aliases.some((alias) => !keys.includes(alias)))
					throw new Error("Choose configured collections only");
			}
			if (!secret(key)) return store.set(key, value);
			const iv = randomBytes(12);
			const cipher = createCipheriv("aes-256-gcm", encryptionKey(config.encryptionKey), iv);
			cipher.setAAD(Buffer.from(JSON.stringify([id, key])));
			const data = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
			await store.set(key, {
				iv: iv.toString("base64"),
				tag: cipher.getAuthTag().toString("base64"),
				data: data.toString("base64"),
			});
		},
	};
}

const providers = [
	"https://analyticsdata.googleapis.com",
	"https://chromeuxreport.googleapis.com",
	"https://oauth2.googleapis.com",
	"https://pagespeedonline.googleapis.com",
	"https://searchconsole.googleapis.com",
	"https://www.googleapis.com",
	"https://api.anthropic.com",
	"https://api.openai.com",
	"https://openrouter.ai",
	"https://treg.to",
	"https://commons.wikimedia.org",
	"https://upload.wikimedia.org",
];
export function httpFor(site: Site, background = false) {
	const allowed = new Set([...providers, ...(site.allowOrigins ?? [])]);
	return {
		async fetch(input: string, init: RequestInit = {}) {
			const url = new URL(input);
			if (background && site.manualTreg && url.origin === "https://treg.to") {
				throw new Error("Start paid Treg research manually in this workspace.");
			}
			const publicSite = url.origin === site.origin && !init.method && !init.headers;
			if (!site.network || url.username || url.password || !(publicSite || allowed.has(url.origin))) {
				throw new Error("External requests require an enabled site and an approved HTTPS origin");
			}
			const response = await fetch(url, {
				...init,
				redirect: "error",
				signal: init.signal ?? AbortSignal.timeout(30000),
			});
			// Provider error bodies can include private payloads or account identifiers.
			if (!response.ok) {
				await response.body?.cancel();
				return new Response(null, {
					status: response.status,
					headers: { "retry-after": response.headers.get("retry-after") ?? "60" },
				});
			}
			return response;
		},
	};
}

export function context(strapi: Core.Strapi, config: Config, siteId: string, cron?: object, background = false): PluginContext {
	const site = siteFor(config, siteId);
	const db = strapi.db.connection;
	const docs = documents(strapi, site);
	let providers: ReturnType<NonNullable<Site["loadProviders"]>> | undefined;
	return {
		site: { url: site.origin },
		...(site.loadProviders && !site.auditOnly && site.network
			? {
					loadProviders: () => (providers ??= site.loadProviders!()),
					requestSpeed: site.requestSpeed,
				}
			: {}),
		...(site.loadReports && !site.auditOnly
			? {
					searchFeed: {
						load: () => site.loadReports!(strapi, "sync"),
						inspections: site.loadInspections
							? async () => (await site.loadInspections!(strapi))?.current
							: undefined,
					},
				}
			: {}),
		url: (path: string) => new URL(path, site.origin).href,
		settings: settingsFor(db, siteId, config),
		kv: collection(db, siteId, "kv"),
		storage: storage(db, siteId),
		...docs,
		cron,
		media:
			site.network && site.uploadImages
				? {
						async upload(filename: string, mime: string, bytes: ArrayBuffer) {
							if (
								!/^image\/(?:png|jpeg|webp)$/.test(mime) ||
								!/^[a-zA-Z0-9_.-]+$/.test(filename) ||
								bytes.byteLength > 10000000
							)
								throw new Error("Unsupported generated image");
							const dir = await mkdtemp(join(tmpdir(), "seo-asset-"));
							try {
								const filepath = join(dir, "asset");
								await writeFile(filepath, new Uint8Array(bytes));
								const [asset] = await strapi
									.plugin("upload")
									.service("upload")
									.upload({
										data: { fileInfo: { name: filename } },
										files: { filepath, originalFilename: filename, mimetype: mime, size: bytes.byteLength },
									});
								return {
									mediaId: String(asset.id),
									url: new URL(asset.url, strapi.config.get("server.url") || site.origin).href,
								};
							} finally {
								await rm(dir, { recursive: true, force: true });
							}
						},
					}
				: undefined,
		http: site.network ? httpFor(site, background) : undefined,
		email:
			site.network && site.useStrapiEmail
				? {
						async send({ subject, text }: { subject: string; text: string }) {
							await strapi
								.plugin("email")
								.service("email")
								.send({ to: site.settings!.digestTo, subject, text });
						},
					}
				: undefined,
		log: { warn: (message: string) => strapi.log.warn("[seo-autopilot/" + siteId + "] " + message) },
	} as unknown as PluginContext;
}
