# SEO Autopilot for EmDash

Native EmDash plugin with React admin pages. Google Search Console is the main data source for your own site; DataForSEO covers competitors, search results, crawls and AI visibility.

## What it does

The admin sidebar gets one **SEO Autopilot** link; a bar on top of each page switches between them. Cost: **free** (local content, Google APIs), **cheap** (DataForSEO Standard queue and OnPage), **billed** (DataForSEO live calls, LLM).

| Page | Does | Data | Cost |
| --- | --- | --- | --- |
| Overview | GA4 page views and live users; clicks, impressions, CTR and position over a chosen date range; health scores; AI Overview citations; number boxes can be dragged into any order (remembered per browser); queries by position; one ranked list of next actions | Search Console, GA4, DataForSEO estimate | Free (estimate billed) |
| Performance | Pages with their queries, queries with cannibalization, GA4 conversions, daily rank tracking per opted-in keyword, index status, learned guidelines | Search Console, URL Inspection, GA4, DataForSEO | Free; tracking cheap |
| Research | Keyword research with LLM clustering, topic map, up to 3 competitors with suggestions, AI visibility | DataForSEO, LLM | Billed |
| Writer | Draft jobs with internal links, source links, cost estimate and monthly spend | DataForSEO, LLM | Billed |
| Site health | On-page checks, crawl, Core Web Vitals, each with a score | Local content, DataForSEO OnPage, CrUX, PageSpeed | Free; crawl cheap |
| Settings | Credentials, budgets, weekly digest, setup check | | |
| Editor panel | Search performance, title and description rewrites, internal links, content score, competitor diff | Search Console, DataForSEO, LLM | Billed |

Not included: backlinks and domain authority (DataForSEO's Backlinks API has a monthly minimum), Google Indexing API (job postings and livestreams only) and IndexNow (needs a file at the site root). AI visibility covers Google AI Overviews and ChatGPT, the platforms DataForSEO LLM Mentions offers.

AI output is only ever saved as a **new draft**, or proposed as an editor patch you review and save.

## Schedule (UTC)

| Task | When | Notes |
| --- | --- | --- |
| Writer and refresh jobs | every minute | one step per run |
| Rank checks | every 10 minutes | collects results, queues keywords older than 22 hours |
| On-page checks | 05:00 daily | also lists new published posts |
| Search Console sync | 06:00 daily | 300 pages, 300 queries, 16 months of daily totals |
| GA4 sync | 06:30 daily | |
| Digest | 08:00 on the chosen weekday | |
| URL Inspection | every 15 minutes | 5 per run, 50 a day, each post weekly |
| Speed | every 20 minutes | one of the top 20 pages, each weekly |
| Crawl | hourly check | starts monthly (billed, once DataForSEO is set up), up to 500 pages |

## Local development

Requirements: Node 22+, an EmDash 1.5+ site, DataForSEO API credentials, a key for an AI provider.

```bash
npm install
npm run typecheck
npm run build
```

Rebuild on save:

```bash
npm run dev
```

`npm run dev` watches and rebuilds; it does not start a site.

### Load it in a site

1. In the site: `npm install file:./plugins/emdash-plugin-seo-autopilot` (adjust the path).
2. Register it in `astro.config.mjs`:

   ```js
   import seoAutopilot from "emdash-plugin-seo-autopilot";

   export default defineConfig({
     integrations: [react(), emdash({ /* ...existing options */ plugins: [seoAutopilot] })],
     vite: {
       // Needed when the plugin folder has its own node_modules.
       resolve: { dedupe: ["react", "react-dom", "emdash", "@cloudflare/kumo", "@phosphor-icons/react", "echarts"] },
     },
   });
   ```

3. Set `EMDASH_ENCRYPTION_KEY` (`.dev.vars` locally, a secret in production). Saving secret settings fails without it.
4. Cron: the site's Worker needs a cron trigger and EmDash's `scheduled` handler. Without it, use the buttons on each page.

The admin pages are styled with the classes already in the EmDash admin stylesheet, so no extra CSS build is needed.

## Configure

- **Domain**: taken from the site URL in the CMS settings. A local site URL is ignored, and the Search Console property is used instead.
- **DataForSEO**: connect with your own account (API login and password), or through [Treg](https://treg.to) with a team token (agent token or dashboard API key). Treg relays the same requests, bills its own prepaid balance and sees what is sent. Through Treg the account balance is not shown, and queued rank checks are asked for one by one (up to 10 per run).
- **AI Provider**: presets for Anthropic, OpenAI and OpenRouter, or any OpenAI-compatible endpoint (https, public address). For OpenRouter and custom endpoints choose the structured output mode the model supports, then use **Check connection** (it sends one tiny request per model). Changing provider or endpoint removes the saved key.
- **Editor panel collections** are fixed in `src/manifest.ts` (`blog`, `posts`). Edit that list and bump the version.
- **Draft collection** and **Tracked collections** default to `blog`. The body field is detected from the schema: a `portableText` field gets Portable Text; a `text` field named `content` or `body` gets Markdown.
- **Google**: create a Cloud service account and enable the Search Console API (and, optionally, the Google Analytics Data API). Add the account's email as a user of the Search Console property and as a Viewer of the GA4 property. Paste the JSON key, the property (`sc-domain:example.com`) and the GA4 property ID.
- **Speed**: an API key with the Chrome UX Report API and PageSpeed Insights API enabled.
- **Budget**: monthly caps for DataForSEO spend (from the `cost` in each response) and LLM tokens. When a cap is reached, billed calls fail and jobs wait.
- **Digest**: sent through a Mailflare send API (URL, API key, sender address, mailbox ID). Sending through the site's EmDash mailer is disabled: the plugin does not request `email:send`.
- Settings has a menu on the right that switches between sections. Under every field a "See …" link shows what it is and where to get it.
- **Activity log** (bottom of Settings) shows the latest run of each task. It loads when opened.
- Use **Settings → Check each API** to see which permission is missing.
- DataForSEO prices change; check the current list before setting caps.

## Upgrading from 0.2

- Rank tracking is now opt-in per keyword (Performance → Tracked keywords). Posts tracked before are listed but no longer checked until you turn them on.
- Keywords taken from slugs are replaced by each post's top Search Console query on the next sync.
- Run the on-page check once: it completes old post records.

## Permissions

This is a native plugin: it runs inside the site's Worker, **not in a sandbox**. The capabilities below limit the context EmDash hands it, but do not isolate it from the site.

| Capability | Why |
| --- | --- |
| `content:read` | Read posts for checks and links; publish and save hooks |
| `content:write` | Create AI drafts (and set their slug) |
| `schema:read` | Detect body fields and URL patterns |
| `admin.editor-draft:read` / `patch` | Editor panel suggestions |
| `network:request:unrestricted` | DataForSEO (or Treg), Google (OAuth, Search Console, GA4, PageSpeed, CrUX), your sitemap, the Mailflare host and the AI endpoint set in Settings, which can be any public host |

## Limits and behaviour

- Jobs run one step per invocation to stay within request time limits. A draft takes about 8 to 12 minutes through cron, depending on length.
- Slow API responses can still time out. A step is tried 3 times, then the job shows **Retry**.
- A rate limit (HTTP 429, or DataForSEO 40202/40209) pauses that service until the retry time.
- On-page checks cover up to 200 published entries across 5 collections. Orphan and link counts consider links inside entry bodies only, not navigation or index pages.
- Page paths for links and the sitemap check come from each collection's URL pattern.
- Content score compares your text with the headings of the competitor pages already fetched.
- Models: with Anthropic, briefs and analysis default to `claude-opus-5-5` and section writing to `claude-sonnet-5-5`, both at effort `low`. OpenAI and OpenRouter default to `gpt-4.1-mini`.
- Drafts may link to your published pages and to the pages read from the search results. Claims without a source are marked `[source needed]`.
- Competitor and search text is untrusted: it is marked as data in prompts, HTML is stripped from output, links are limited to the addresses offered, and learned guidelines can be removed on Performance.

## Publishing

Native plugins ship as npm packages (they cannot be listed in the sandboxed marketplace). Add a LICENSE file, set `"private": false`, then `npm run build` and `npm publish`.
