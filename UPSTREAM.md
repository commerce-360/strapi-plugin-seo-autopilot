# SEO Autopilot for EmDash

Mini Ahrefs / SemRush plugin for EmDash. It measures how a site does in search and in AI answers (keywords, intents, competitors, citations) and lists the actions that raise those numbers.

Google Search Console is the main data source for your own site; Treg covers keyword metrics, competitors, search results, crawls, AI answers and backlinks. Each number shows its source: **GSC** (measured), **Treg** (Treg estimate) or **AI** (the model's reading). Where Search Console and Treg both have a value, Search Console wins.

<p align="center">
  <img src="screenshots/overview.png" alt="Overview" width="960"><br>
</p>

<table>
  <tr>
    <td align="center"><img src="screenshots/keywords.png" alt="Keywords" width="420"><br>Keywords</td>
    <td align="center"><img src="screenshots/pages.png" alt="Pages" width="420"><br>Pages</td>
    <td align="center"><img src="screenshots/content.png" alt="Content" width="420"><br>Content</td>
    <td align="center"><img src="screenshots/audit.png" alt="Audit" width="420"><br>Audit</td>
  </tr>
</table>

## What it does

The admin sidebar gets one **SEO Autopilot** link; a bar on top of each page switches between them. Cost: **free** (local content, Google APIs), **cheap** (Treg Standard queue and OnPage), **billed** (Treg live calls, LLM).

| Page | Does | Data | Cost |
| --- | --- | --- | --- |
| Overview | Site profile, scorecards (audit, keywords, intents, AI visibility, competitors, backlinks), keywords by position over time, top opportunities | Stored data | Free; site analysis billed |
| Opportunities | Every suggestion as a rule over stored data, grouped into content, links and technical, with one action per row | Stored data | Free |
| Keywords | Organic keywords with filters, top pages, site structure, daily tracking, keyword lists, research and topic map | Search Console, Treg, LLM | Refresh and research billed; tracking cheap |
| Competitors | Up to 3 competitors with suggestions, traffic share, content gap, common keywords, link intersect | Treg | Billed |
| AI visibility | Buyer questions checked in Google AI Overviews and ChatGPT, cited domains, brand mentions | Treg, LLM | Billed |
| Backlinks | Backlink and linking website totals, a table of referring pages with anchor and target grouped by site, recent links, broken links, anchors, new and lost per month. Off by default | Treg | Billed |
| Audit | On-page checks, crawl, Core Web Vitals (each with a score), internal links | Local content, Treg OnPage, CrUX, PageSpeed | Free; crawl cheap |
| Writer | Draft and refresh jobs with internal links, source links, cost estimate and monthly spend | Treg, LLM | Billed |
| Queue | Weekly slots that start queued articles and refreshes | Stored data | Billed per started item |
| Performance | GA4 page views and live users; clicks, impressions, CTR and position over a chosen date range; pages, queries, conversions, index status, learned guidelines | Search Console, URL Inspection, GA4, Treg estimate | Free (estimate billed) |
| Settings | Credentials, budgets, backlinks switch, weekly digest, setup check | | |
| Editor panel | Search performance, title and description rewrites, internal links, content score, competitor diff | Search Console, Treg, LLM | Billed |

### Setup

On first use, opening Overview goes to the **Analyze your site** page, with the steps on the left: connect services, connect Google, run analysis, competitors, and keywords. Analysis results appear in the Run analysis step. Click Continue when ready. Google, competitors and keywords can be skipped. **Run setup again**, at the bottom of Overview, reopens it with saved values kept. The arrow beside the title leaves it for Overview; Back and Continue stay at the bottom. Keywords are suggested from brand terms, products and seed keywords, opportunities and Search Console queries. Competitors carry an AI likelihood score from 0 (unlikely) to 100 (close competitor), and keywords an AI relevance score on the same scale.

**Analyze your site** reads published entries from the tracked collections, plus Search Console and GA4 data when connected. Nothing is crawled. One AI request produces a profile (summary, audience, products, topic pillars, brand terms, seed keywords, likely competitors) that you can edit; a second request scores the suggested keywords. Research, competitor suggestions, buyer questions and drafts use it. Analyzing again is suggested after 10 new posts.

### Content queue

Tick rows on **Opportunities** and use **Add to queue**. Write queues a new article and Refresh queues an audit of an existing post. Open **Content → Schedule → Manage** and select **Schedule** to set weekly times in your browser’s time zone, draft length, and formats. The calendar displays those occurrences in UTC. Drag a keyword from the Writing Queue onto a future slot, or select the keyword and click a time. Move it to a different slot to reschedule or return it to the queue to remove its date. Past calendar entries use publication dates from EmDash.

Reserved items use their assigned slots. Other queued keywords take the next open slot in queue order. Returning an item from the calendar clears its date until you assign it again. Each slot starts a draft or refresh proposal, and **Manage → Automation** controls publishing. New drafts rotate through the selected formats. Reorder items, remove them, or choose **Start now** on Content. Writing slots are checked every minute while the schedule is active, and a slot missed by more than a day is skipped. Every started item spends Treg and AI credit within the monthly caps. The queue holds up to 100 items.

Open **SEO checklist** in a saved post’s **Settings** sidebar. **Recheck current draft** reads edits to the title, excerpt and body. The checklist uses the site audit’s editorial targets. Automated publication has additional checks below.

The Writing Queue adds image placeholders to new drafts. In **Draft images** in the **SEO tools** editor panel, you can find a replacement through Wikimedia Commons or Treg, or generate an image through the provider configured under **Settings → AI Settings**. Save the draft to keep the replacement. Auto-publishing requires an image and resolved placeholders.

**Automation** (in the Manage dialog, all off by default, each stopped by Pause):

- **Fill the queue**: when fewer than the chosen number of items wait, the best opportunities with a click estimate are added, skipping a keyword that overlaps a post or queued item we already have and any post refreshed in the last 60 days.
- **Research new keywords** works with auto-fill and an active weekly schedule. When the queue is below its target, it researches up to one site-profile seed per UTC day, using Treg and the configured AI budget. Results appear in Keyword Research history. Eligible ideas compete for open writing slots using the usual relevance, click estimates and overlap rules.
- **Publish drafts that pass the checks**: a draft is published after the hold time, at most the chosen number a week. Checks: 600 or more words, two or more headings, the keyword mentioned, a title up to 70 characters, a 50 to 170 character description, no `[source needed]`, no placeholder text, only HTTPS or published internal links, and no near copy of a published title. A draft that fails stays a draft with the reasons listed; **Publish now** overrides. Needs a host that lets plugins publish.
- **Refresh posts that earn nothing**: posts are read at 28 and 56 days from Search Console. One with under 5 clicks that ranks below 20 is queued first for a refresh audit, and when it finishes the proposal's missing sections and description are added to the live post (a failure leaves the proposal in the editor panel).
- **Learned weights**: per intent, real clicks against the estimate (needs 3 posts, kept between 0.5 and 1.5) adjust how rows are ranked.

### Opportunity rules

| Group | Rules |
| --- | --- |
| Content | Low-hanging fruit, easy wins, AI Overviews and snippets, content gap, missing from AI answers, declining traffic, stale pages, cannibalization, low click rate |
| Links | Internal link opportunities, generic link text, link intersect (backlinks), broken backlinks (backlinks) |
| Technical | Critical audit errors, not indexed |

Each rule's condition is shown on the Opportunities page. A rule is empty until its data exists.

Low-hanging fruit, AI Overviews and snippets, and cannibalization list one row per page.

Each list has a column per number it knows; numbers from 1,000 are shortened, with the exact one on hover. Headers sort the listed rows. Ticked rows save their keywords to a keyword list named after the rule.

Rows show estimated extra clicks a month where a rule can tell: reaching position 3 on a page we improve, position 5 with a new page, recovering lost clicks, or reaching the usual click rate. Typical click rates by position are used, so read the number as a way to order work, not a forecast. Ordering weights the clicks by relevance, intent (transactional, then commercial, then informational) and, for keyword rows we have to rank for, difficulty. Top lists show each page once and keep two places for rows without an estimate.

Keyword rules (low-hanging fruit, easy wins, AI Overviews and snippets, content gap, cannibalization) share one filter:

- Our own brand and its misspellings are left out.
- Navigational searches and competitor brand names are left out, unless the search is a comparison ("alternative", "vs", "migrate").
- Keywords need an AI relevance score of 50 or more. Scores are added on a keyword refresh, on adding a competitor, and with **Score keywords**. Ideas and competitor keywords stay hidden until scored; keywords we rank for show until a score rules them out. Without an AI key, new keywords must share a word with a topic pillar or seed keyword.
- Content gap skips competitors with an AI score under 60.

Not included: Google Indexing API (job postings and livestreams only) and IndexNow (needs a file at the site root). AI visibility covers Google AI Overviews and ChatGPT only.

AI output is only ever saved as a **new draft**, or proposed as an editor patch you review and save.

## Schedule (UTC)

| Task | When | Notes |
| --- | --- | --- |
| Writer and refresh jobs | every minute | one step per run |
| Content queue | every minute | starts items when slots are due and fills the queue every 15 minutes when enabled |
| Auto-publish | every 30 minutes | checks queued drafts, publishes when on, applies finished refreshes |
| Post results | daily | reads posts at 28 and 56 days, queues refreshes, learns weights |
| Rank checks | every 10 minutes | collects results, queues keywords older than 22 hours |
| Buyer questions | every 10 minutes | 4 checks per run, each question monthly (billed, after the first manual check) |
| On-page checks | 01:00 | also lists new published posts and finds internal link ideas. Website → Update numbers sets the hour and whether this is daily or weekly |
| Search Console sync | 01:10 | 300 pages, 300 queries, 16 months of daily totals, a monthly position snapshot |
| GA4 sync | 01:20 | |
| Digest | 08:00 on the chosen weekday | |
| URL Inspection | every 15 minutes | 5 per run, 50 a day, each post weekly |
| Speed | every 20 minutes | one of the top 20 pages, each weekly |
| Crawl | hourly check | starts monthly (billed, once Treg is set up), up to 500 pages |
| Keyword refresh | 01:30 check | monthly (billed), only after the first refresh by hand |
| Backlink refresh | 01:40 check | monthly (billed), only with backlinks on and after the first refresh by hand |

## Local development

Requirements: Node 22+, an EmDash 1.5+ site, a Treg token, a key for an AI provider.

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

### Admin typography

Match the EmDash dashboard by keeping plugin admin text at **13px or smaller**. Apply the limit to headings, metric values, controls, dialogs, and chart labels and tooltips. Use font weight and spacing for visual hierarchy.

## Configure

- **Domain**: taken from the site URL in the CMS settings. A local site URL is ignored, and the Search Console property is used instead.
- **Treg**: connect with a team token (agent token or dashboard API key). Requests are billed to your prepaid balance. Queued rank checks are polled individually, up to 10 per run. [Treg](https://treg.to)
- **AI Provider**: presets for Anthropic, OpenAI and OpenRouter, or any OpenAI-compatible endpoint (https, public address). For OpenRouter and custom endpoints choose the structured output mode the model supports, then use **Check connection** (it sends one tiny request per model). Changing provider or endpoint removes the saved key.
- **Editor panel collections** are fixed in `src/manifest.ts` (`blog`, `posts`). Edit that list and bump the version.
- **Draft collection** and **Tracked collections** default to `blog`. The body field is detected from the schema: a `portableText` field gets Portable Text; a `text` field named `content` or `body` gets Markdown.
- **Google**: create a Cloud service account and enable the Search Console API (and, optionally, the Google Analytics Data API). Add the account's email as a user of the Search Console property and as a Viewer of the GA4 property. Paste the JSON key, the property (`sc-domain:example.com`) and the GA4 property ID.
- **Speed**: an API key with the Chrome UX Report API and PageSpeed Insights API enabled.
- **Budget**: monthly caps for Treg spend (from the `cost` in each response) and LLM tokens. When a cap is reached, billed calls fail and jobs wait. **Ranked keywords per refresh** (default and maximum 1,000) limits the keyword refresh, which Treg bills per row.
- **Backlinks** (Treg section, off by default): Treg bills each call against your prepaid balance. If a backlink endpoint is unavailable through Treg, the page reports the error and omits that section.
- **Digest**: sent through a Mailflare send API (URL, API key, sender address, mailbox ID). Sending through the site's EmDash mailer is disabled: the plugin does not request `email:send`.
- Settings has a menu on the right that switches between sections. Under every field a "See …" link shows what it is and where to get it.
- **Activity log** (bottom of Settings) shows the latest run of each task. It loads when opened.
- Use **Settings → Check each API** to see which permission is missing.
- Treg prices change; check the current list before setting caps.

## Upgrading from 0.3

- Site health is now **Audit**; Research is split into **Keywords**, **Competitors** and **AI visibility**.
- Analytics moved from Overview to **Performance**; tracked keywords moved from Performance to **Keywords → Tracked**.
- Next actions are replaced by **Opportunities**.
- New data appears after you analyze your site, refresh keywords, run the audit and sync Search Console. Billed refreshes start repeating monthly only after you run them once.

## Upgrading from 0.2

- Rank tracking is now opt-in per keyword (Keywords → Tracked). Posts tracked before are listed but no longer checked until you turn them on.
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
| `network:request:unrestricted` | Treg, Google (OAuth, Search Console, GA4, PageSpeed, CrUX), your sitemap, the Mailflare host and the AI endpoint set in Settings, which can be any public host |

## Limits and behaviour

- Jobs run one step per invocation to stay within request time limits. A draft takes about 8 to 12 minutes through cron, depending on length.
- Slow API responses can still time out. A step is tried 3 times, then the job shows **Retry**.
- A rate limit (HTTP 429, or API status 40202/40209) pauses that service until the retry time.
- A keyword refresh reads the top ranked keywords only, metrics for up to 700 Search Console queries, and ideas from your profile's seeds and pillars.
- Backlink lists are capped to the top rows Treg returns, not a full export.
- At most 30 buyer questions and 20 keyword lists of 200 keywords.
- On-page checks cover up to 200 published entries across 5 collections. Orphan and link counts consider links inside entry bodies only, not navigation or index pages.
- Page paths for links and the sitemap check come from each collection's URL pattern.
- Content score compares your text with the headings of the competitor pages already fetched.
- Models: with Anthropic, briefs and analysis default to `claude-opus-5-5` and section writing to `claude-sonnet-5-5`, both at effort `low`. OpenAI and OpenRouter default to `gpt-4.1-mini`.
- Drafts may link to your published pages and to the pages read from the search results. Claims without a source are marked `[source needed]`.
- Briefs stay inside topics the site can cover, name a unique angle from first-party excerpts, and place the keyword in the title, slug, description and opening. Sections open with the answer. Competitor outlines skip encyclopedias, social networks, marketplaces and similar ranking pages when a real competitor URL is available.
- Competitor and search text is untrusted: it is marked as data in prompts, HTML is stripped from output, links are limited to the addresses offered, and learned guidelines can be removed on Performance. The site profile is built from your content and search queries, and is shown for review.

## Publishing

Native plugins ship as npm packages (they cannot be listed in the sandboxed marketplace). Add a LICENSE file, set `"private": false`, then `npm run build` and `npm publish`.
