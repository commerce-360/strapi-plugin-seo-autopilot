import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { Core } from "@strapi/strapi";
import type { PluginContext } from "emdash";
import type { Knex } from "knex";
import { providers as credentials, groups, type Provider } from "../connections";
import { SETTINGS_SCHEMA } from "../../src/manifest";
import { collection, storage } from "./store";
import { documents } from "./content";
import { siteFor, type Site, type Config } from "./config";

function encryptionKey(key?: string) {
	if (!key || !/^[a-fA-F0-9]{64}$/.test(key))
		throw new Error("Configure a 32-byte hex encryption key before saving credentials.");
	return Buffer.from(key, "hex");
}

// References point at one encrypted site setting. Never duplicate secrets in the registry.
type Ref = { id: string; origin: string; document?: string };
type Link = { from: Ref; to: Ref[] };
function ref(id: string, site: Site): Ref {
	return { id, origin: site.origin, document: site.websiteId };
}
function same(target: Ref, config: Config, id: string) {
	const site = config.sites[id];
	return target.id === id && !!site && target.origin === site.origin && target.document === site.websiteId;
}
const registry = (db: Knex) => collection(db, "@portfolio", "connections");
function eligible(site: Site, p: Provider) {
	return site.network && !site.auditOnly && !credentials[p].keys.some((k) => Object.hasOwn(site.settings ?? {}, k));
}
function approved(site: Site, p: Provider, values: Record<string, unknown>) {
	if (!eligible(site, p) || !values[credentials[p].keys[0]]) return false;
	if (p === "writing") return ["anthropic", "openai", "openrouter"].includes(String(values.llmProvider));
	if (p === "mail") {
		try {
			const url = new URL(String(values.mailflareUrl));
			return (
				url.protocol === "https:" &&
				site.allowOrigins?.includes(url.origin) &&
				!!values.mailflareMailboxId &&
				!!values.mailflareFrom
			);
		} catch {
			return false;
		}
	}
	return true;
}
export async function linksFor(db: Knex, config: Config, id: string) {
	const links: Partial<Record<Provider, string>> = {};
	const { items } = await registry(db).query();
	for (const item of items) {
		const p = item.id as Provider;
		const link = item.data as Link;
		if (
			groups.includes(p) &&
			eligible(siteFor(config, id), p) &&
			link.to.some((target) => same(target, config, id))
		)
			links[p] = link.from.id;
	}
	return links;
}
export async function linkProvider(db: Knex, config: Config, ids: string[], p: Provider, source: string | null) {
	if (!groups.includes(p) || !ids.length) throw new Error("Invalid connection");
	const bindings = registry(db);
	const before = await bindings.getVersioned(p);
	const current = before?.value as Link | undefined;
	const kept = (current?.to ?? []).filter((r) => !ids.includes(r.id) && same(r, config, r.id));
	let next = current;
	if (source !== null) {
		const site = siteFor(config, source);
		if (ids.includes(source) || !eligible(site, p))
			throw new Error("Choose a separate website with its own connection");
		if (kept.length && current && !same(current.from, config, source))
			throw new Error("Include all existing links to change the shared source");
		const raw = await settingsFor(db, source, config).local();
		if (!approved(site, p, raw)) throw new Error("Set up the provider at the source first");
		for (const id of ids) {
			const target = siteFor(config, id);
			if (!approved(target, p, raw)) throw new Error("Incompatible target");
			if (p === "mail") {
				const local = await settingsFor(db, id, config).local();
				if (local.digestTo && Number(local.digestDay) >= 0)
					throw new Error("Pause scheduled email before linking Mailflare");
			}
		}
		next = { from: ref(source, site), to: [...kept, ...ids.map((id) => ref(id, config.sites[id]))] };
	} else if (current) next = { from: current.from, to: kept };
	if (next && !(await bindings.compareAndSet(p, before?.revision ?? null, next)).applied)
		throw new Error("Connections changed. Reload before trying again");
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
	async function local(): Promise<Record<string, unknown>> {
		const { items } = await store.query();
		const saved = Object.fromEntries(items.map((r) => [r.id, decrypt(r.id, r.data)]));
		return { ...defaults, ...saved, ...site.settings };
	}
	async function list() {
		const values = await local();
		const { items } = await registry(db).query();
		for (const item of items) {
			const p = item.id as Provider;
			const link = item.data as Link;
			if (!groups.includes(p) || !eligible(site, p) || !link.to.some((r) => same(r, config, id))) continue;
			// Never follow chains, remapped domains, custom endpoints or host credentials.
			const src = link.from.id;
			const raw = same(link.from, config, src) ? await settingsFor(db, src, config).local() : {};
			const ready = approved(site, p, raw) && approved(config.sites[src], p, raw);
			for (const key of credentials[p].keys) values[key] = ready ? (raw[key] ?? "") : "";
		}
		return Object.entries(values).map(([key, value]) => ({
			key,
			value,
		}));
	}
	return {
		local,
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
				if (aliases.some((alias) => !keys.includes(alias))) throw new Error("Choose configured collections only");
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

export function context(
	strapi: Core.Strapi,
	config: Config,
	siteId: string,
	cron?: object,
	background = false,
): PluginContext {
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
							await strapi.plugin("email").service("email").send({ to: site.settings!.digestTo, subject, text });
						},
					}
				: undefined,
		log: { warn: (message: string) => strapi.log.warn("[seo-autopilot/" + siteId + "] " + message) },
	} as unknown as PluginContext;
}
