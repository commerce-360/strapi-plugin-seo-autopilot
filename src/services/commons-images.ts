import type { PluginContext } from "emdash";
import { cleanText } from "../lib/blocks";
import type { CommonsImage } from "../lib/draft-image-types";
import { requestJson } from "../lib/http";
import type { CommonsPage, CommonsResponse } from "./commons-image-types";

const ORIGIN = "https://commons.wikimedia.org";
const RASTER_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

function reusableImage(page: CommonsPage): CommonsImage | undefined {
	const info = page.imageinfo?.[0];
	if (!info?.mime || !RASTER_TYPES.has(info.mime)) return;
	const src = info.thumburl ?? info.url ?? "";
	if (!src.startsWith("https://upload.wikimedia.org/wikipedia/commons/")) return;
	const metadata = info.extmetadata;
	const code = metadata?.License?.value?.toLowerCase();
	const license = cleanText(metadata?.LicenseShortName?.value);
	const rawLicenseUrl = (metadata?.LicenseUrl?.value ?? "").replace(/^http:\/\/creativecommons\.org\//, "https://creativecommons.org/");
	const licenseUrl = /^https:\/\/creativecommons\.org\/(?:licenses|publicdomain)\/[a-z0-9/.-]+$/i.test(rawLicenseUrl) ? rawLicenseUrl : "";
	const author = cleanText(metadata?.Artist?.value).replace(/[\[\]]/g, "").slice(0, 120);
	const attributed = /^cc-by(?:-sa)?-(?:2\.0|2\.5|3\.0|4\.0)$/.test(code ?? "");
	// Keep licenses that permit reuse and require a usable credit for attribution licenses.
	if (!license || (!attributed && code !== "cc0" && code !== "pd")) return;
	if (attributed && (!author || !licenseUrl.startsWith("https://creativecommons.org/licenses/"))) return;
	return {
		pageId: page.pageid,
		title: cleanText(page.title.replace(/^File:/, "").replace(/\.[a-z0-9]+$/i, "").replaceAll("_", " ")).replace(/[\[\]]/g, "").slice(0, 150),
		src,
		sourceUrl: `${ORIGIN}/?curid=${page.pageid}`,
		author,
		license: license.replace(/[\[\]]/g, "").slice(0, 80),
		licenseUrl,
	};
}

async function commonsImages(ctx: PluginContext, query: Record<string, string>): Promise<CommonsImage[]> {
	const url = new URL("/w/api.php", ORIGIN);
	url.search = new URLSearchParams({
		action: "query",
		format: "json",
		formatversion: "2",
		prop: "imageinfo",
		iiprop: "url|mime|extmetadata",
		iiurlwidth: "960",
		iiextmetadatafilter: "License|LicenseShortName|LicenseUrl|Artist",
		...query,
	}).toString();
	const result = await requestJson<CommonsResponse>(ctx, "Wikimedia Commons", url.href, {
		headers: { "Api-User-Agent": "Mailflare SEO Autopilot (https://mailflare.co/)" },
	});
	if (result.error) throw new Error(result.error.info || "Wikimedia Commons could not return images");
	return (result.query?.pages ?? [])
		.sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
		.flatMap((page) => reusableImage(page) ?? []);
}

export async function searchCommonsImages(ctx: PluginContext, query: string): Promise<CommonsImage[]> {
	return (await commonsImages(ctx, { generator: "search", gsrnamespace: "6", gsrlimit: "12", gsrsearch: query })).slice(0, 3);
}

export async function getCommonsImage(ctx: PluginContext, pageId: string): Promise<CommonsImage | undefined> {
	if (!/^\d{1,12}$/.test(pageId)) return;
	return (await commonsImages(ctx, { pageids: pageId }))[0];
}
