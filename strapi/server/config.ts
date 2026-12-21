import type { Core } from "@strapi/strapi";
import type { Snapshot } from "./inventory";

export type Mapping = {
	// Host-defined population and text extraction only run on the server.
	projection?: {
		filters: Record<string, unknown>;
		populate: Record<string, unknown>;
		body: (entry: Record<string, unknown>) => string;
		// Only the host can assemble a valid record for a structured content type.
		draft?: (values: Record<string, unknown>, documentId?: string) => Promise<Record<string, unknown>>;
		editorBody?: (entryId: string, fields: Record<string, unknown>) => Promise<string>;
		editorPatch?: (
			before: string,
			after: string,
			fields: Record<string, unknown>,
			entryId: string,
		) => Promise<Record<string, unknown>>;
		beforePublish?: (documentId: string, locale?: string) => Promise<void>;
		defaultLocale?: string;
	};
	uid: string;
	path: string;
	slug?: string;
	title?: string;
	description?: string;
	body?: string;
	locale?: string;
	// Same constraints for reads and for drafts. Use a site discriminator for a shared collection.
	scope?: Record<string, string | boolean | number>;
	drafts?: boolean;
	publish?: boolean;
};
export type ReportMetric = {
	url: string;
	query?: string;
	clicks: number;
	impressions: number;
	ctr: number;
	position: number | null;
};
export type ReportSummary = {
	trend?: { date: string; clicks: number; impressions: number; position: number | null }[];
	observedAt?: string;
	previousPages?: ReportMetric[];
	previousQueries?: ReportMetric[];
	partial?: boolean;
	pages?: ReportMetric[];
	queries?: ReportMetric[];
	queryPeriod?: string;
	engine: string;
	start: string;
	end: string;
	clicks: number | null;
	impressions: number | null;
	ctr: number | null;
	position: number | null;
	availability: string;
};
export type Pilot = {
	observedAt: string;
	rows: {
		country: string;
		query: string;
		url: string;
		position: number | null;
		previousPosition: number | null;
		checkedAt: string | null;
		searchVolume: number | null;
		competitors: { url: string; position: number }[];
	}[];
	opportunities: { country: string; query: string; url: string; searchVolume: number | null }[];
};
export type Site = import("../../src/lib/worker").ProviderFeed & {
	loadKeywords?: () => Promise<Pilot | null>;
	providerConfigError?: boolean;
	loadReports?: (strapi: Core.Strapi, view: string) => Promise<ReportSummary[]>;
	auditOnly?: boolean;
	loadInspections?: (
		strapi: Core.Strapi,
	) => Promise<{ current: Snapshot; previous?: Snapshot; note?: string } | null>;
	websiteId?: string;
	origin: string;
	collections: Record<string, Mapping>;
	inventoryFile?: string;
	previousInventoryFile?: string;
	settings?: Record<string, string | number>;
	defaults?: Record<string, string | number>;
	uploadImages?: boolean;

	allowOrigins?: string[];
	network?: boolean;
	cron?: boolean;
	useStrapiEmail?: boolean;
	adminDigests?: boolean;
	manualTreg?: boolean;
};
export type Config = {
	sites: Record<string, Site>;
	encryptionKey?: string;
	access?: (strapi: Core.Strapi, user: unknown) => Promise<"all" | { documentId: string; domain: string }[]>;
	discover?: (strapi: Core.Strapi) => Promise<Record<string, Site>>;
	credentialKey?: (strapi: Core.Strapi) => string | undefined;
	identifySite?: (strapi: Core.Strapi, uid: string, id: string) => Promise<string | undefined>;
};
export const defaults: Config = { sites: {} };

export function validate(config: Config) {
	for (const [id, site] of Object.entries(config.sites)) {
		if (!/^[a-z0-9][a-z0-9.-]{0,62}$/.test(id)) throw new Error("Invalid SEO site identifier");
		for (const flag of [
			site.network,
			site.cron,
			site.useStrapiEmail,
			site.adminDigests,
			site.manualTreg,
			site.auditOnly,
		]) {
			if (flag !== undefined && typeof flag !== "boolean") throw new Error("Set site flags to true or false");
		}
		if (
			site.useStrapiEmail &&
			(!site.network || typeof site.settings?.digestTo !== "string" || !site.settings.digestTo.trim())
		) {
			throw new Error("Using the Strapi mailer requires network access and a host-managed digestTo address");
		}
		if (site.adminDigests && (!site.network || !site.cron || typeof site.loadReports !== "function"))
			throw new Error("Weekly reports require a scheduled site with search reports");
		if (site.auditOnly && (site.network || site.cron))
			throw new Error("Audit-only sites require manual local runs");
		if (site.loadInspections && typeof site.loadInspections !== "function")
			throw new Error("Invalid inspection reader");
		for (const origin of [site.origin, ...(site.allowOrigins ?? [])]) {
			const u = new URL(origin);
			if (u.origin !== origin || u.protocol !== "https:") throw new Error("Configure an exact HTTPS origin");
		}
		for (const [alias, m] of Object.entries(site.collections)) {
			if (!/^[a-z][a-z0-9-]*$/.test(alias) || !/^api::[\w-]+\.[\w-]+$/.test(m.uid) || !/^\/(?!\/)/.test(m.path))
				throw new Error("Invalid SEO collection mapping");
			if ([m.drafts, m.publish].some((flag) => flag !== undefined && typeof flag !== "boolean"))
				throw new Error("Set collection permissions to true or false");
			if (
				m.scope !== undefined &&
				(!m.scope ||
					typeof m.scope !== "object" ||
					Array.isArray(m.scope) ||
					Object.entries(m.scope).some(
						([key, value]) =>
							!/^[A-Za-z][A-Za-z0-9_]*$/.test(key) ||
							["id", "documentId", "publishedAt", "locale", "createdBy", "updatedBy"].includes(key) ||
							!["string", "number", "boolean"].includes(typeof value),
					))
			)
				throw new Error("Use simple equality fields for the site scope");
			if (m.locale === "*" && m.drafts && !m.projection?.defaultLocale)
				throw new Error("Set a default locale for localized drafts");
			if (((m.projection && typeof m.projection.draft !== "function") || site.auditOnly) && (m.drafts || m.publish))
				throw new Error("Read-only mappings cannot write drafts or publish");
			if (
				m.projection &&
				(m.scope || !m.projection.filters || typeof m.projection.body !== "function" || !m.projection.populate)
			)
				throw new Error("Invalid read-only projection");
			if (m.publish && !m.drafts) throw new Error("Publishing requires an explicitly writable draft collection");
		}
	}
}
export function siteFor(config: Config, id: string) {
	if (!Object.hasOwn(config.sites, id)) throw new Error("Unknown SEO site");
	return config.sites[id];
}
