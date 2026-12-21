import { getFetchClient } from "@strapi/strapi/admin";

export type Site = {
	id: string;
	origin: string;
	network: boolean;
	auditOnly: boolean;
	cron: boolean;
	collections: { alias: string; uid: string; locale?: string; drafts: boolean; publish: boolean }[];
};
export const permissions = [{ action: "plugin::seo-autopilot.manage", subject: null }];
export async function request<T>(route: string, input?: unknown, site?: string) {
	const response = await getFetchClient().post<{ data: T }>("/seo-autopilot/" + route, { input, site });
	return response.data.data;
}
let current: Site;
export const currentSite = () => current;
let navigate: (to: string) => void;
export function bind(site: Site, go: typeof navigate) {
	current = site;
	navigate = go;
}
export const post = <T>(route: string, input: unknown) => request<T>(route, input, current.id);
const base = () => window.location.pathname.split("/plugins/seo-autopilot")[0];
export function siteHref(page: string, site?: string) {
	const url = new URL(base() + "/plugins/seo-autopilot/" + page, window.location.origin);
	if (site) url.searchParams.set("site", site);
	return url.pathname + url.search + url.hash;
}
export const pageHref = (page: string) => siteHref(page, current.id);
export function visitHref(path: string) {
	const url = new URL(path, window.location.origin);
	navigate(url.pathname.slice(base().length) + url.search + url.hash);
}
export const goTo = (page: string) => visitHref(pageHref(page));
export function contentHref(alias: string, id: string) {
	const mapping = current.collections.find((c) => c.alias === alias);
	if (!mapping) return pageHref("pages");
	const [documentId, locale] = mapping.locale === "*" ? id.split("@") : [id, mapping.locale];
	const query = locale ? "?plugins[i18n][locale]=" + encodeURIComponent(locale) : "";
	return (
		base() +
		"/content-manager/collection-types/" +
		encodeURIComponent(mapping.uid) +
		"/" +
		encodeURIComponent(documentId) +
		query
	);
}
