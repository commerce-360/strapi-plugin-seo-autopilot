/** SERP pages that rank but are not sites we should copy structure from. */

const REFERENCE_HOSTS = [
	"wikipedia.org",
	"britannica.com",
	"youtube.com",
	"reddit.com",
	"quora.com",
	"facebook.com",
	"instagram.com",
	"twitter.com",
	"x.com",
	"linkedin.com",
	"pinterest.com",
	"tiktok.com",
	"medium.com",
	"amazon.com",
	"ebay.com",
	"etsy.com",
	"stackoverflow.com",
	"stackexchange.com",
	"yelp.com",
	"tripadvisor.com",
	"trustpilot.com",
	"semrush.com",
	"ahrefs.com",
	"moz.com",
	"chatgpt.com",
	"openai.com",
	"claude.ai",
	"perplexity.ai",
	"gemini.google.com",
];

const SKIP_PATH = /\/(tag|tags|author|category|archive|feed|rss|login|signup|register|cart|checkout|privacy|terms)(\/|$)/i;

const hostOf = (domain: string) => domain.toLowerCase().replace(/^www\./, "");

/** True for encyclopedias, social, marketplaces, directories, tools, and government or academic hosts. */
export function isReferenceSerp(domain: string, url = ""): boolean {
	const host = hostOf(domain);
	if (!host) return false;
	if (/(^|\.)(gov|edu)(\.|$)/.test(host) || /\.(gov|edu|ac)\.[a-z]{2}$/.test(host)) return true;
	if (REFERENCE_HOSTS.some((item) => host === item || host.endsWith(`.${item}`))) return true;
	try {
		return SKIP_PATH.test(new URL(url).pathname);
	} catch {
		return SKIP_PATH.test(url);
	}
}
