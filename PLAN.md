# SEO Autopilot: next version plan

Goal: make Google Search Console (GSC) the main data source for our own site, use DataForSEO for what only it can see (competitors, SERPs, crawls, AI visibility), and cut billed calls.

Six admin pages (one fewer than now) plus the editor panel. Each feature is tagged with its data source and cost:

- **free**: local content, GSC, GA4, PageSpeed, CrUX
- **cheap**: DataForSEO standard queue, OnPage
- **billed**: DataForSEO live calls, LLM

## Pages

| Page | Replaces | Purpose |
| --- | --- | --- |
| Overview | Overview | What changed, what to do next |
| Performance | Ranks | How our pages do in search (real data) |
| Research | Competitors + Writer's research form | What to write next |
| Writer | Writer | Draft jobs |
| Site health | Audit | What is broken on the site |
| Settings | Settings | Credentials, budgets, digest |
| Editor panel | Editor panel | Fix one post in place |

---

### 1. Overview

- **KPIs**: GSC clicks, impressions, CTR and average position over the last 28 days, compared with the 28 days before (free). The DataForSEO traffic estimate is still shown when GSC is not connected.
- **Next actions**: one ranked list merged from every page, with one button per row:
  - Striking distance: position 5–20 with many impressions → "Refresh audit".
  - Low CTR: CTR below the expected value for the position → "Rewrite title".
  - Decay: clicks down 30% or more → "Refresh audit".
  - Cannibalization: one query split across two or more of our pages → "Review".
  - Not indexed: from URL Inspection → "Inspect".
  - Site health errors → "Open".
  - Competitor gaps → "Write".
- **Charts**: GSC daily clicks and impressions over 16 months; ranking distribution.
- **AI visibility summary**: share of tracked keywords where we are cited in a Google AI Overview.

### 2. Performance (replaces Ranks)

- **Pages table** (free, GSC): page, clicks, impressions, CTR, position, 28-day change, status (Rising / Stable / Decaying, from clicks instead of SERP position), top query.
  - Expanding a row lists every query for that page. Secondary keywords come from here.
- **Queries table** (free, GSC): query, best page, position, CTR, and a cannibalization flag.
- **Conversions** (free, GA4 Data API, optional): organic sessions, engagement rate and key events per landing page. Used to rank refresh work by value.
- **Tracked keywords** (cheap, opt-in per keyword): exact daily SERP position through the DataForSEO **Standard queue** instead of Live.
  - Per keyword: position, 7d/30d change, AI Overview present, AI Overview cites us.
  - Default tracked keyword per post = its top GSC query, no longer the slug.
- **Index status** (free, GSC URL Inspection API, 2,000 per day): indexed or not, Google-selected canonical, last crawl. Runs on publish and weekly for every post.
- **Learned guidelines**: moved here unchanged.

### 3. Research (merges Competitors and the Writer's research form)

- **Keyword research** (billed): seed keyword or URL → DataForSEO Labs suggestions plus `related_keywords`.
  - LLM clustering replaces the shared-word grouping.
  - Each cluster shows total volume, difficulty, intent and whether we already rank (GSC).
- **Competitors** (billed, cached): as today (up to 3 domains: traffic chart, common keywords, keyword gap).
  - New: "Suggest competitors" from DataForSEO Labs `competitors_domain`.
- **AI visibility** (billed, optional): DataForSEO LLM Mentions for brand and product terms in ChatGPT, Perplexity and Google AI Mode, with competitors side by side.
- **Topic map**: clusters grouped by status: covered (we have a page), gap (no page), weak (page ranks below 20). "Write" on a gap queues a Writer job.

### 4. Writer

- As today: keyword, format, length, instructions, job progress, open draft.
- **Internal links** (free + LLM): the brief step gets our published titles and URLs and adds 3–5 internal links to the draft. It also suggests older posts that should link to the new one; those are shown on the job, never applied automatically.
- **Sources**: sections can cite pages from the SERP step. The model must not invent facts, and every claim that needs a source is marked for the editor.
- **Cost estimate** per job before queueing (SERP + pages + LLM tokens).
- Default model for section writing: Sonnet 5.5. Opus stays an option.

### 5. Site health (replaces Audit)

Three levels, each with its own score and "Run" button:

- **On-page** (free, local content), adds to the current 7 checks:
  - keyword in title, H1 and first paragraph
  - image alt text missing
  - internal links in and out, orphan pages (no internal link points to them)
  - slug too long
  - noindex set on a published entry
  - published entry missing from the sitemap
- **Crawl** (cheap, DataForSEO OnPage, monthly or on demand), task-based so it fits the step-job model:
  - broken links (internal and external)
  - redirect chains
  - canonical errors
  - duplicate content
  - missing structured data
  - hreflang problems
- **Speed** (free, PageSpeed Insights + CrUX API, weekly, top 20 pages by clicks): LCP, INP and CLS field data, with lab score as fallback.

Every issue row links to the entry editor or the URL.

### 6. Settings

- **Site**: target domain, location, language, draft collection, tracked collections.
- **DataForSEO**: login, password.
- **AI writer**: provider, model, key.
- **Google**: one service account JSON shared by GSC and GA4, plus:
  - GSC property
  - GA4 property ID
  - PageSpeed API key
  - a setup check that calls each API and reports which permission is missing
- **Budget**: monthly cap for DataForSEO spend and LLM tokens. Jobs pause when it is reached; the current spend is shown. DataForSEO returns `cost` on every response, so this can be exact.
- **Digest**: weekly email (recipient, day). Contents: KPI changes, top 5 next actions, new decays, new index problems.

### Editor panel

Keeps today's competitor diff and "Add section", and adds:

- **Performance strip**: this post's GSC clicks, CTR, position and top queries (free).
- **Rewrite title / description**: when CTR is low, propose 3 options from the top queries (LLM). "Apply" patches the draft as today.
- **Internal links**: suggest 3–5 links to our other posts, shown with anchor text and target; inserted on click.
- **Content score**: coverage of the subtopics and terms found in the top results already fetched by the diff (no extra DataForSEO call).

## Background jobs

| Job | Schedule | Source | Cost |
| --- | --- | --- | --- |
| GSC sync: page × query for the last 28 and previous 28 days, plus daily totals | daily | GSC | free |
| GA4 sync: organic landing pages | daily | GA4 | free |
| Rank check for opt-in keywords: post task, collect when ready | daily | DataForSEO Standard queue | cheap |
| URL Inspection: new posts first, then oldest checked | daily, 50 per run | GSC | free |
| On-page audit | daily | local | free |
| Crawl | monthly | DataForSEO OnPage | cheap |
| Speed | weekly | PageSpeed / CrUX | free |
| Digest | weekly | Mailflare send API or the site's mailer | free |
| Writer / refresh jobs | every minute, one step | DataForSEO, LLM | billed |

GSC rows are stored as one snapshot per page (top 50 queries each) and one daily totals series, not one row per day per query. That keeps storage bounded.

## Plugin changes

- **Allowed hosts**:
  - `searchconsole.googleapis.com` (URL Inspection)
  - `analyticsdata.googleapis.com` (GA4)
  - `pagespeedonline.googleapis.com`
  - `chromeuxreport.googleapis.com`
  - the digest sender
- **Service account scopes**: `webmasters.readonly` plus `analytics.readonly`.
- **New storage collections**:
  - `pages`: GSC and GA4 snapshot per URL
  - `queries`
  - `issues`: site health
  - `spend`: budget ledger
- **Rank checks** move from `/serp/google/organic/live/advanced` to `task_post` + `tasks_ready` + `task_get`.
- **Not planned**:
  - Google Indexing API: limited to job postings and livestreams.
  - IndexNow: needs a key file at the site root, so it is site work, not plugin work.
  - Backlinks: the DataForSEO Backlinks API has a monthly minimum; revisit later.

## Phases

1. **GSC core**: GSC sync, Performance page, Overview from GSC, tracked keyword from top query, Standard queue rank checks, budget ledger.
2. **Site health**: on-page checks, internal link map and orphans, URL Inspection, Speed.
3. **Writer and editor**: internal links in drafts and the panel, title rewrite from CTR, content score, sources.
4. **Research and AI**: merged Research page, LLM clustering, topic map, AI Overview tracking, LLM Mentions.
5. **Reporting**: GA4 conversions, weekly digest, OnPage crawl.

Pricing above is relative. Check DataForSEO's current price list before setting budget defaults.
