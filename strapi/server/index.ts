import type { Core } from "@strapi/strapi";
import { action, view } from "../../src/api";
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
const routes = ["editor", "sites", "view", "action", "inventory", "checklist", "schedule"].map((name) => ({
	method: "POST",
	path: "/" + name,
	handler: "autopilot." + name,
	config: {
		policies: ["admin::isAuthenticatedAdmin", { name: "admin::hasPermissions", config: { actions: [manage] } }],
	},
}));

function controllers({ strapi }: Host) {
	const config = configFor(strapi);
	return Object.fromEntries(
		routes.map(({ path }) => [
			path.slice(1),
			async (http: any) => {
				http.set("Cache-Control", "private, no-store");
				const { site: id, input = {} } = http.request.body ?? {};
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
					for (const [key, site] of Object.entries(config.sites)) {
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
					(path === "/schedule" ||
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
			for (const [siteId, site] of Object.entries(config.sites)) {
				if (site.auditOnly) continue;
				for (const [alias, mapping] of Object.entries(site.collections)) {
					if (params.uid !== mapping.uid) continue;
					const docId = (result as any)?.documentId ?? (params.params as any)?.documentId;
					if (!docId) continue;
					try {
						const ctx = context(strapi, config, siteId);
						if (!(await loadSettings(ctx)).trackedCollections.includes(alias)) continue;
						const content = ctx.content!;
						const url = await content.getPublicUrl!(alias, docId);
						const tracked = store(ctx).tracked;
						const key = alias + ":" + docId;
						if (!url) {
							await tracked.delete(key);
						} else if (!["update", "create"].includes(params.action) || (result as any)?.publishedAt) {
							const item = await content.get(alias, docId);
							if (item)
								await register(ctx, alias, {
									id: docId,
									slug: item.slug || "",
									title: String(item.data.title ?? ""),
								});
						}
					} catch {
						strapi.log.warn("[seo-autopilot] Could not update tracking. Run a local audit to refresh this site.");
					}
				}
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
		schedules = scheduler(strapi, configFor(strapi));
		await schedules.start();
	},
	destroy() {
		schedules?.stop();
		schedules = undefined;
	},
};
