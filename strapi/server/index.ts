import type { Core } from "@strapi/strapi";
import { action, view } from "../../src/api";
import { editorPanel } from "../../src/ui/editor-panel";
import { postChecklist } from "../../src/ui/post-checklist";
import { runOnPage, healthKey } from "../../src/services/health";
import { gscEnabled } from "../../src/services/google";
import { syncWorker, syncWorkerInspections } from "../../src/services/sync";
import { register } from "../../src/services/register";
import { loadSettings } from "../../src/lib/settings";
import { store } from "../../src/lib/store";
import { defaults, siteFor, validate, type Config } from "./config";
import { context, linksFor } from "./context";
import { type Provider, providers } from "../connections";
import { batch, report, scopeFor } from "./portfolio";
import { inventory } from "./inventory";
import { record } from "./store";
import { subscribe, subscribers, weeklyReport } from "./weekly";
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

const read = "plugin::seo-autopilot.read";
const readerRoutes = new Set(["directory", "report"]);
const routes = [
	"directory",
	"report",
	"summary",
	"batch",
	"editor",
	"sites",
	"view",
	"action",
	"inventory",
	"checklist",
	"tools",
	"schedule",
].map((name) => ({
	method: "POST",
	path: "/" + name,
	handler: "autopilot." + name,
	config: {
		policies: [
			"admin::isAuthenticatedAdmin",
			{ name: "admin::hasPermissions", config: { actions: [readerRoutes.has(name) ? read : manage] } },
		],
	},
}));

// Populate the stores used by research, suggestions, the writer and the
// scheduler. Workspace visits require no outbound requests or paid services.
const loadingSites = new Map<string, Promise<void>>();
async function prepare(id: string, ctx: ReturnType<typeof context>) {
	const pending = loadingSites.get(id);
	if (pending) return pending;
	const task = (async () => {
		const settings = await loadSettings(ctx);
		const direct = gscEnabled(settings);
		if (!direct) await syncWorker(ctx, settings.gscSiteUrl);
		const version = await ctx.kv.getVersioned("strapi:changed");
		if (version?.value || !(await ctx.kv.get(healthKey("onpage")))) {
			await runOnPage(ctx, true);
			if (version) await ctx.kv.compareAndSet("strapi:changed", version.revision, false);
		}
		if (!direct) await syncWorkerInspections(ctx);
	})().finally(() => loadingSites.delete(id));
	loadingSites.set(id, task);
	return task;
}
const workspaceViews = new Set([
	"home",
	"rankings",
	"sitePages",
	"content",
	"performance",
	"health",
	"opportunities",
	"keywords",
	"setup",
	"settings",
	"writer",
	"dashboard",
]);

function controllers({ strapi }: Host) {
	const config = configFor(strapi);
	return Object.fromEntries(
		routes.map(({ path }) => [
			path.slice(1),
			async (http: any) => {
				http.set("Cache-Control", "private, no-store");
				const { site: id, input = {} } = http.request.body ?? {};
				const reader = readerRoutes.has(path.slice(1));
				if (reader && !config.access) return http.forbidden("Site assignments are unavailable.");
				if (path === "/sites" || path === "/directory" || path === "/batch") await refresh(strapi);
				const scope = await scopeFor(strapi, config, http.state?.user);
				if (!reader && !scope.manage) return http.forbidden("Administrator access required.");
				const sites = scope.sites;
				if (path === "/directory") {
					http.body = { data: Object.entries(sites).map(([id, s]) => ({ id, origin: s.origin, cron: !!s.cron })) };
					return;
				}
				if (path === "/batch") {
					try {
						http.body = { data: await batch(strapi, config, input, (id) => schedules?.forSite(id)) };
					} catch {
						return http.badRequest(
							"Check your selection, provider settings or schedule. No shared connection was changed.",
						);
					}
					return;
				}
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
				if (reader && (typeof id !== "string" || !Object.hasOwn(sites, id)))
					return http.forbidden("Choose an assigned site.");
				if (typeof id !== "string" || !Object.hasOwn(sites, id)) return http.badRequest("Choose a configured site");
				const site = siteFor(config, id);
				if (
					site.auditOnly &&
					(path === "/tools" ||
						path === "/schedule" ||
						(path === "/view" && !["nav", "health"].includes(input?.name)) ||
						(path === "/action" && input?.action_id !== "onpage_run"))
				)
					return http.forbidden("Only local audits are enabled");
				const ctx = context(
					strapi,
					config,
					id,
					schedules?.forSite(id),
					path === "/view" || reader || path === "/summary",
				);
				try {
					let data;
					switch (path) {
						case "/summary":
						case "/report":
							data = await report(strapi, config, id, ctx, input?.section, !reader);
							break;
						case "/view":
							if (site.loadReports && !site.auditOnly && workspaceViews.has(input.name)) {
								try {
									await prepare(id, ctx);
								} catch {
									strapi.log.warn("[seo-autopilot] Workspace refresh failed. Showing the saved data.");
								}
							}
							data = await view(ctx, input);
							if (site.loadKeywords && ["rankings", "competitors", "opportunities"].includes(input.name))
								data = { ...data, pilot: await site.loadKeywords() };
							if (input.name === "settings") {
								const links = await linksFor(strapi.db.connection, config, id);
								data = {
									...data,
									links,
									managed: Object.keys(site.settings ?? {}),
									manualTreg: site.manualTreg,
									...(site.adminDigests
										? {
												weekly: await weeklyReport(strapi, site, ctx)
													.then(({ week, generatedAt, text }) => ({ week, generatedAt, text }))
													.catch(() => null),
												subscribed: !!(await subscribers(strapi, id).get(String(http.state?.user?.id))),
											}
										: {}),
									providerConfigError: !!site.providerConfigError,
								};
							}
							if (site.loadReports && ["home", "performance", "sitePages", "rankings"].includes(input.name))
								data = { ...data, reports: await site.loadReports(strapi, input.name) };
							break;
						case "/action":
							if (input.action_id === "subscribe_weekly" || input.action_id === "unsubscribe_weekly") {
								if (!site.adminDigests || !http.state?.user?.isActive || !http.state.user.email)
									return http.forbidden("Weekly email is unavailable.");
								const enabled = input.action_id === "subscribe_weekly";
								await subscribe(strapi, id, http.state.user.id, enabled);
								data = {
									type: "success",
									message: enabled
										? "Weekly reports will go to your Strapi account email."
										: "Weekly email stopped.",
								};
								break;
							}
							if (input.action_id === "save_settings" && input.values) {
								const links = await linksFor(strapi.db.connection, config, id);
								const keys = (Object.keys(links) as Provider[]).flatMap((p) => [...providers[p].keys]);
								if (keys.length) {
									const current = await loadSettings(ctx);
									if (
										keys.some(
											(k) =>
												input.values[k] != null &&
												input.values[k] !== "" &&
												input.values[k] !== current[k as keyof typeof current],
										)
									) {
										data = {
											type: "error",
											message:
												"This connection is shared. Switch to site settings in All websites → Integrations before editing it.",
										};
										break;
									}
									input.values = Object.fromEntries(
										Object.entries(input.values).filter(([k]) => !keys.includes(k as (typeof keys)[number])),
									);
								}
							}
							if (input.action_id === "save_settings" && site.settings && input.values) {
								const locked = Object.keys(site.settings).filter((key) => {
									const next = input.values[key];
									return next != null && next !== "" && next !== site.settings?.[key];
								});
								if (locked.length) {
									data = {
										type: "error",
										message:
											"These settings are managed by the host. Leave them unchanged to save other settings. " +
											locked.join(", "),
									};
									break;
								}
								input.values = Object.fromEntries(
									Object.entries(input.values).filter(([key]) => !Object.hasOwn(site.settings!, key)),
								);
							}
							data = await action(ctx, input);
							if (input.action_id === "save_settings" && input.values?.trackedCollections && site.loadReports)
								await ctx.kv.set("strapi:changed", true);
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
						const ctx = context(strapi, config, siteId, schedules?.forSite(siteId), true);
						if (
							site.loadReports &&
							(params.action === "publish" ||
								params.action === "unpublish" ||
								params.action === "delete" ||
								(result as any)?.publishedAt)
						)
							await ctx.kv.set("strapi:changed", true);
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
				uid: "read",
				displayName: "Read SEO reports for assigned websites",
			},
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
