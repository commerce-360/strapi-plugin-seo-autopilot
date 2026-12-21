import type { Core } from "@strapi/strapi";
import { action, view } from "../../src/api";
import { editorPanel } from "../../src/ui/editor-panel";
import { postChecklist } from "../../src/ui/post-checklist";
import { register } from "../../src/services/register";
import { loadSettings } from "../../src/lib/settings";
import { store } from "../../src/lib/store";
import { defaults, siteFor, validate, type Config } from "./config";
import { context } from "./context";
import { inventory } from "./inventory";
import { record } from "./store";
import { scheduler } from "./schedules";
import { schedulePublication } from "./publication";

const id = "seo-autopilot";
const manage = "plugin::seo-autopilot.manage";
type Host = { strapi: Core.Strapi };
const configFor = (s: Core.Strapi): Config => s.config.get("plugin::seo-autopilot") as Config;
let schedules: ReturnType<typeof scheduler> | undefined;
let loading: Promise<void> | undefined;
async function refresh(strapi: Core.Strapi) {
	const config = configFor(strapi);
	if (!config.discover) return;
	if (!loading)
		loading = (async () => {
			const sites = await config.discover!(strapi);
			validate({ ...config, sites });
			config.sites = sites;
			await schedules?.start();
		})().finally(() => {
			loading = undefined;
		});
	await loading;
}

const routes = ["editor", "sites", "view", "action", "inventory", "checklist", "tools", "schedule"].map(
	(name) => ({
		method: "POST",
		path: "/" + name,
		handler: "autopilot." + name,
		config: {
			policies: [
				"admin::isAuthenticatedAdmin",
				{ name: "admin::hasPermissions", config: { actions: [manage] } },
			],
		},
	}),
);

function controllers({ strapi }: Host) {
	const config = configFor(strapi);
	return Object.fromEntries(
		routes.map(({ path }) => [
			path.slice(1),
			async (http: any) => {
				http.set("Cache-Control", "private, no-store");
				const { site: id, input = {} } = http.request.body ?? {};
				if (path === "/sites") await refresh(strapi);
				if (path === "/editor") {
					const { uid, documentId, locale } = input ?? {};
					if (
						typeof uid !== "string" ||
						typeof documentId !== "string" ||
						!documentId ||
						(locale != null && (typeof locale !== "string" || !/^[a-zA-Z0-9-]+$/.test(locale)))
					)
						return http.badRequest("Invalid document");
					http.body = { data: null };
					const owner = await config.identifySite?.(strapi, uid, documentId);
					for (const [key, site] of Object.entries(config.sites)) {
						if (config.identifySite && key !== owner) continue;
						for (const [alias, m] of Object.entries(site.collections)) {
							if (uid !== m.uid || (m.locale === "*" ? !locale : m.locale && m.locale !== locale)) continue;
							const row = await (strapi.documents(m.uid as any) as any).findFirst({
								fields: ["documentId"],
								filters: { $and: [m.projection?.filters ?? m.scope ?? {}, { documentId }] },
								...(locale ? { locale } : {}),
							});
							if (row) {
								http.body = {
									data: {
										site: key,
										collection: alias,
										entryId: m.locale === "*" ? documentId + "@" + locale : documentId,
										tools: !site.auditOnly,
									},
								};
								return;
							}
						}
					}
					return;
				}
				if (path === "/sites") {
					http.body = {
						data: Object.entries(config.sites).map(([id, site]) => ({
							id,
							origin: site.origin,
							network: !!site.network,
							auditOnly: !!site.auditOnly,
							cron: !!site.cron,
							collections: Object.entries(site.collections).map(([alias, m]) => ({
								alias,
								uid: m.uid,
								locale: m.locale,
								drafts: !!m.drafts,
								publish: !!m.publish,
							})),
						})),
					};
					return;
				}
				if (typeof id !== "string" || !Object.hasOwn(config.sites, id))
					return http.badRequest("Choose a configured site");
				const site = siteFor(config, id);
				if (
					site.auditOnly &&
					(path === "/tools" ||
						path === "/schedule" ||
						(path === "/view" && !["nav", "health"].includes(input?.name)) ||
						(path === "/action" && input?.action_id !== "onpage_run"))
				)
					return http.forbidden("Only local audits are enabled");
				const ctx = context(strapi, config, id, schedules?.forSite(id));
				try {
					let data;
					switch (path) {
						case "/view":
							data = await view(ctx, input);
							if (site.loadReports && ["home", "performance", "sitePages", "rankings"].includes(input.name))
								data = { ...data, reports: await site.loadReports(strapi, input.name) };
							break;
						case "/action":
							data = await action(ctx, input);
							break;
						case "/inventory":
							data = await inventory(site, strapi);
							break;
						case "/schedule":
							data = await schedulePublication(ctx, site, input);
							break;
						case "/tools": {
							const { collection, entryId, fields = {}, command = {} } = input;
							if (
								typeof collection !== "string" ||
								!Object.hasOwn(site.collections, collection) ||
								typeof entryId !== "string"
							)
								throw new Error();
							const saved = await ctx.content!.get(collection, entryId);
							if (!saved) throw new Error();
							const m = site.collections[collection];
							const draftFields = {
								title: fields.title ?? saved.data.title,
								description: fields.description ?? saved.data.description,
								body: m.projection?.editorBody
									? await m.projection.editorBody(entryId, fields)
									: (fields.body ?? saved.data.body),
							};
							const draft = {
								fields: draftFields,
								fieldDefinitions: [
									{ slug: "title", type: "string" },
									{ slug: "description", type: "string" },
									{ slug: "body", type: "text" },
								],
							};
							if (command.type === "check") {
								data = {
									checks: await postChecklist(ctx, {
										collection,
										entryId,
										fields: {
											...draftFields,
											"seo.title": draftFields.title,
											"seo.description": draftFields.description,
										},
									}),
								};
								break;
							}
							const result = await editorPanel(ctx, { ...command, draft }, {
								entry: { collection, id: entryId },
							} as any);
							const changes: Record<string, unknown> = {};
							for (const op of (result as any).patch?.operations ?? []) {
								if (op.op !== "set" || typeof op.value !== "string") continue;
								if (op.field === "body" && m.projection) {
									if (!m.projection.editorPatch) throw new Error();
									Object.assign(
										changes,
										await m.projection.editorPatch(String(draftFields.body), op.value, fields, entryId),
									);
								} else if (["title", "description", "body"].includes(op.field)) changes[op.field] = op.value;
							}
							data = { blocks: result.blocks, toast: result.toast, changes };
							break;
						}
						case "/checklist": {
							const { collection, entryId } = input;
							if (!Object.hasOwn(site.collections, collection) || typeof entryId !== "string")
								return http.badRequest("Select an entry");
							const checks = await postChecklist(ctx, { collection, entryId });
							const proposal = await store(ctx).proposals.get(collection + ":" + entryId);
							data = { checks, proposal };
							break;
						}
					}
					http.body = { data: data ?? null };
				} catch {
					return http.badRequest(
						"Could not load this SEO request. Check the site mapping, permissions and provider settings.",
					);
				}
			},
		]),
	);
}

export default {
	config: { default: defaults, validator: validate },
	contentTypes: { record },
	controllers: { autopilot: controllers },
	routes: { admin: { type: "admin", routes } },
	register({ strapi }: Host) {
		strapi.documents.use(async (params, next) => {
			const result = await next();
			if (!["publish", "update", "create", "unpublish", "delete"].includes(params.action)) return result;
			const config = configFor(strapi);
			const uid = String(params.uid);
			if (
				!Object.values(config.sites).some(
					(site) => !site.auditOnly && Object.values(site.collections).some((m) => m.uid === uid),
				)
			)
				return result;
			const docId = (result as any)?.documentId ?? (params.params as any)?.documentId;
			if (!docId) return result;
			try {
				const owner = await config.identifySite?.(strapi, uid, docId);
				for (const [siteId, site] of Object.entries(config.sites)) {
					if (site.auditOnly || (owner && owner !== siteId)) continue;
					for (const [alias, m] of Object.entries(site.collections)) {
						if (uid !== m.uid) continue;
						const ctx = context(strapi, config, siteId, schedules?.forSite(siteId));
						const entries = (result as any)?.entries ?? [result];
						for (const entry of entries) {
							const locale = entry?.locale ?? (params.params as any)?.locale;
							if (m.locale === "*" && (!locale || locale === "*")) continue;
							if (m.locale && m.locale !== "*" && locale && locale !== m.locale) continue;
							const id = m.locale === "*" ? docId + "@" + locale : docId;
							const tracked = store(ctx).tracked;
							if (params.action === "delete" || params.action === "unpublish") {
								await tracked.delete(alias + ":" + id);
								continue;
							}
							if (!entry?.publishedAt || (config.identifySite && !owner)) continue;
							if (!(await loadSettings(ctx)).trackedCollections.includes(alias)) continue;
							const item = await ctx.content!.get(alias, id);
							if (item && (await ctx.content!.getPublicUrl!(alias, id)))
								await register(ctx, alias, {
									id,
									slug: item.slug || "",
									title: String(item.data.title ?? ""),
								});
						}
					}
				}
			} catch {
				strapi.log.warn("[seo-autopilot] Could not update tracking. Run a local audit to refresh this site.");
			}
			return result;
		});
	},
	async bootstrap({ strapi }: Host) {
		await strapi.admin.services.permission.actionProvider.registerMany([
			{
				section: "plugins",
				pluginName: id,
				uid: "manage",
				displayName: "Manage SEO Autopilot across configured sites",
			},
		]);
		const config = configFor(strapi);
		if (config.credentialKey) config.encryptionKey = config.credentialKey(strapi);
		schedules = scheduler(strapi, config);
		if (config.discover) await refresh(strapi);
		await schedules.start();
	},
	destroy() {
		schedules?.stop();
		schedules = undefined;
	},
};
