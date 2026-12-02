# SEO Autopilot: 0.4 plan

Goal: measure how the site performs in search and in AI answers (keywords, intents, competitors, citations), and suggest the actions that raise those numbers. Every number and suggestion is backed by data wherever possible.

The 0.3 plan (Search Console as the main source, Performance, Site health, Writer, Settings) is done; see git history for it.

## Principles

- **Learn first.** The plugin learns the site before it suggests anything. Research, competitor suggestions, AI visibility prompts and writer briefs all use what it learned.
- **Backed data.** Each number shows its source:
  - **GSC**: real data from Search Console (or GA4)
  - **DFS**: DataForSEO estimate
  - **AI**: inferred by the model
  When GSC and DFS both have a value, GSC wins and DFS fills the gaps (keywords Search Console does not report, competitors).
- **Every suggestion is a filter over stored data**, with the rule shown, never a free-form model opinion.
- **Cost tags** as before: **free** (local content, Google APIs), **cheap** (DataForSEO Standard queue, OnPage), **billed** (DataForSEO live calls, LLM).

## Setup

A separate page titled **Analyze your site**, without the top bar: steps as a menu on the left, the chosen step on the right, an exit arrow beside the title and Back and Continue at the bottom. Overview opens it until it is finished or exited once; **Run setup again** at the bottom of Overview reopens it.

1. Connect DataForSEO (or Treg) and an AI provider.
2. Connect Search Console (and GA4). Optional.
3. Run the analysis (builds the site profile, scores competitors and suggested keywords 0 to 100).
4. Review the results.
5. Pick competitors. Optional.
6. Pick keywords to track. Optional.

A completed step opens the next one. Competitors and keywords allow several picks, so they wait for **Continue**. Earlier steps stay open to view; later ones are locked until reached.

## Site profile (analyze your site)

No crawl. The content is already in the database.

- **Inputs** (free): published entries from the tracked collections (title, description, headings, body excerpt), GSC top pages and queries, GA4 landing pages if configured.
- **Output** (AI, billed once per run): summary, audience, products or services, topic pillars, brand terms, seed keywords, candidate competitors.
- Stored as one record, editable on Overview. Saving it fills **Brand and product terms** in Settings when that field is empty.
- Re-run on demand, and suggested again when 10 or more entries were published since the last run.
- Used as context by keyword clustering, competitor suggestions, AI visibility prompts and the writer brief (audience, tone, products).

## Pages

| Page | Purpose |
| --- | --- |
| Overview | Scorecards and the top opportunities |
| Opportunities | Every suggestion, grouped, with one action per row |
| Keywords | Organic keywords, top pages, site structure, tracked keywords, keyword lists, research |
| Competitors | Organic competitors, content gap, link intersect (when backlinks are on) |
| AI visibility | Citations in AI answers, and who is cited instead |
| Backlinks | Only when the backlinks toggle is on |
| Audit | On-page, crawl, speed, internal links (today's Site health) |
| Writer | Draft and refresh jobs (unchanged) |
| Performance | GSC and GA4 analytics (takes the numbers now on Overview) |
| Settings | Credentials, budgets, digest, backlinks toggle |

The editor panel stays as it is.

---

### 1. Overview

SEO and AEO at a glance. One card per area, each linking to its page. Page views, live users and the GSC trend charts move to Performance.

- **Site profile**: AI summary of the business, with **Edit** and **Analyze again**.
- **Audit**: score per level, error and warning counts, **Fix**.
- **Keywords**: organic keywords (GSC, else DFS), estimated traffic, keywords by position band (1–3, 4–10, 11–20, 21–50, 51+) as a stacked chart over time, top movers up and down.
- **Intents**: keyword count and clicks per intent (informational, navigational, commercial, transactional).
- **AI visibility**: share of tracked keywords cited in Google AI Overviews, mentions in ChatGPT, the top domains cited instead of us.
- **Competitors**: our estimated traffic against up to 3 competitors (chart exists), common keywords, gap count.
- **Backlinks** (when on): referring domains, backlinks, new and lost this month.
- **Top opportunities**: tabs Quick wins / Competitor gaps / Site issues, 5 rows each, each with its action, and a link to Opportunities.

### 2. Opportunities

One list per rule, grouped. Each group shows a count, the rule, its data source and the action. Rows replace today's Next actions.

**Content**

| Rule | Data | Action |
| --- | --- | --- |
| Low-hanging fruit: we rank 4–15; sorted by volume divided by difficulty | GSC queries, DFS `ranked_keywords` | Refresh / Write |
| Easy wins: high volume, low difficulty, matches a topic pillar, no page of ours ranks | DFS Labs keyword ideas, site profile | Write |
| AI Overview and featured snippet: we rank 2–8, the result shows an AI Overview or snippet that does not cite us | DFS `ranked_keywords` SERP features, tracked SERPs | Refresh |
| Content gap: competitors rank, we do not | DFS `domain_intersection` (exists) | Write |
| Declining traffic: clicks down over 6 months | GSC daily totals per page | Refresh |
| Stale pages: not updated in a long time and few clicks | entry `updatedAt`, GSC | Refresh |
| Cannibalization: one query split across two or more pages | GSC (exists) | Review |
| Low CTR for the position | GSC (exists) | Rewrite title |

**Links**

| Rule | Data | Action |
| --- | --- | --- |
| Internal link opportunities: a page mentions another page's top query but does not link to it | local content, GSC (free) | Open both |
| Generic anchors ("click here", "read more") on internal links | local content (free) | Edit |
| Link intersect: domains linking to 2 or more competitors, not to us | backlinks (toggle) | Open |
| Broken backlinks: external links to our URLs that return 404 | backlinks (toggle), crawl | Add redirect |

**Technical**

| Rule | Data | Action |
| --- | --- | --- |
| Critical issues | Audit (exists) | Fix |
| Not indexed | URL Inspection (exists) | Inspect |

Every Write or Refresh action opens the Writer with the keyword, cluster and site profile filled in.

### 3. Keywords

Tabs:

- **Organic keywords**: table of every keyword we rank for. Columns: keyword, intent, volume, difficulty, CPC, SERP features, position, change, clicks (GSC) or estimated traffic (DFS), URL, branded. Filters: position band, intent, volume, difficulty, branded, SERP feature, URL. Chart above the table: keywords per position band over time.
- **Top pages**: per URL, clicks or estimated traffic, keyword count, top keyword, change.
- **Site structure**: the same totals grouped by path folder (`/blog/`, `/docs/`) (GSC, free).
- **Tracked keywords**: today's rank tracking, moved here from Performance.
- **Keyword lists**: save keywords from any table into named lists; a list can be tracked or sent to the Writer.
- **Research**: today's keyword research and topic map; seeds default to the site profile's pillars.

Intent comes from DFS Labs search intent and is cached per keyword. Branded uses the brand terms.

### 4. Competitors

- **Organic competitors**: suggested from DFS `competitors_domain` and the site profile, with shared keywords and traffic share. Add up to 3 (as today).
- **Content gap**: today's keyword gap, with intent and difficulty filters.
- **Common keywords**: who ranks higher, by how much.
- **Link intersect**: when backlinks are on.

### 5. AI visibility

- **Prompts**: questions buyers ask, generated from the site profile and editable. For each, whether we are cited in Google AI Overviews and ChatGPT, and which domains are cited instead (DFS LLM Mentions, billed).
- **Cited domains**: domains AI answers cite for our topics, ranked; ours highlighted.
- **Mentions**: today's brand and competitor mention counts.
- Each uncited prompt can become an opportunity (Write, or Refresh the closest page).

### 6. Backlinks (optional)

Off by default. A toggle in Settings turns it on; the page and the backlink cards and rules appear only when it is on.

- Referring domains, backlinks, new and lost per month, anchors, broken backlinks.
- Refreshed monthly and on demand; cached so pages read storage only.
- **Direct DataForSEO**: the Backlinks API needs its own subscription with a monthly minimum. Settings says so next to the toggle.
- **Treg**: pay per call from the prepaid balance, no minimum. Its catalog lists DataForSEO Backlinks (referring domains); confirm which endpoints are available with `GET /catalog/search?q=backlinks` before building each view, and hide the views it does not support.
- **Override past decision**: 0.3 left backlinks out (README, "Not included"). This adds them behind a toggle; the README changes with it.

### 7. Audit

Today's Site health, renamed, plus:

- **Internal links**: most linked pages, orphan pages, generic anchors (local content, free).
- Every issue links to the entry editor or the URL (as today).

### 8. Performance

Takes from Overview: GA4 page views and live users, GSC clicks, impressions, CTR and position with the date range and charts. Tracked keywords move to Keywords. Everything else unchanged.

## Ranking history

- **Backfill**: DFS `historical_rank_overview` (already called) returns monthly keyword counts per position band; store them for the chart.
- **GSC**: a monthly snapshot of our queries per position band, written by the daily sync on the first day of each month.
- Stored as one KV record (one row per month and source).

## Storage changes

- `keywords` (new collection): ranked keywords cache (DFS `ranked_keywords` plus metrics for GSC queries), with intent, difficulty, SERP features and URL; indexed by `volume`, `updatedAt`. Merging with GSC happens on read.
- KV records, one each: site profile, position history, keyword lists, buyer questions and their results, backlinks (only when on).
- Keywords tracked without a post are `tracked` records with id `kw:<hash>` and no URL.

## Cost notes

- `ranked_keywords` and Labs keyword ideas are billed per row: refresh monthly, cap rows (default 1,000), and count against the DataForSEO budget.
- The site profile is one LLM call over trimmed inputs.
- AI visibility prompts are billed per prompt: default 20, refreshed monthly.
- Backlinks are billed per call; refreshed monthly only.

## Phases

1. **Analyze**: site profile, Setup page, new Overview, move analytics to Performance.
2. **Keywords**: `ranked_keywords` cache, Organic keywords table and filters, intents, top pages, site structure, ranking history.
3. **Opportunities**: the rule engine and page, replacing Next actions; internal link and anchor rules.
4. **Competitors and AI visibility**: competitor tabs, prompts, cited domains.
5. **Backlinks**: toggle, Treg endpoint check, page, link rules.
6. **Lists**: keyword lists, tracking and Writer from a list.

Check DataForSEO's current price list before setting row caps and budget defaults.
