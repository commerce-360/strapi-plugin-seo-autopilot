# SEO Autopilot for Strapi 5

A Strapi admin plugin for auditing published content, finding internal link problems and tracking search visibility across multiple websites. This fork adapts [Hieu Nguyen’s SEO Autopilot](https://github.com/hieunc229/emdash-plugin-seo-autopilot) to the Strapi Document Service, database, admin permissions and scheduler.

**Start locally.** The on-page audit, internal link reports, saved-entry checklist and index recovery report work without provider credentials. Network calls, scheduled work, draft writing and publishing are all off by default. Installing this plugin adds a private table to your Strapi database. It adds no public API or frontend script.

## Build and install

Use Node 22.22.2 or later in the Node 22 line, Strapi 5.61 or later in the 5.x series and React 18. This repository builds an installable archive. No npm registry release is required.

```sh
git clone https://github.com/commerce-360/strapi-plugin-seo-autopilot.git
cd strapi-plugin-seo-autopilot
npm ci --legacy-peer-deps
npm run typecheck
npm test
npm pack
```

Run the following in your Strapi application, adjusting the path to the archive. Keep the archive available to your CI build if you use a file dependency.

```sh
npm install ../strapi-plugin-seo-autopilot/strapi-plugin-seo-autopilot-0.4.0.tgz
```

Merge the plugin entry into your existing `config/plugins.ts`. Replace the UID and field names with those from your collection type.

```ts
export default ({ env }) => ({
  'seo-autopilot': {
    enabled: true,
    config: {
      encryptionKey: env('SEO_AUTOPILOT_KEY'),
      sites: {
        primary: {
          origin: 'https://example.org',
          collections: {
            articles: {
              uid: 'api::article.article',
              path: '/blog/{slug}',
              title: 'title',
              slug: 'slug',
              description: 'description',
              body: 'body',
            },
          },
          network: false,
          cron: false,
          inventoryFile: env('SEO_INSPECTIONS_FILE'),
          previousInventoryFile: env('SEO_PREVIOUS_INSPECTIONS_FILE'),
        },
      },
    },
  },
})
```

1. Back up the database and start in a test environment. Rebuild the admin with `npm run build` and start the application with `npm run start`.
2. Grant **Manage SEO Autopilot across configured sites** to trusted Strapi administrators. This permission covers every configured site and its mapped content, including drafts. It does not apply per-tenant Content Manager role filters.
3. Open **SEO Autopilot** and choose **Run** under **On-page**. Open a saved entry in Content Manager and choose **Check saved content** for its SEO checklist. Save changes before checking again.
4. Select **Index recovery** to compare inspection reports. This view works independently of the Strapi article audit and can include pages generated outside the CMS.

## Mapping sites

- Give each site a stable ID. Settings, jobs, reports and monthly usage are stored by site ID in `seo_autopilot_records`. Changing an ID starts a separate history.
- For shared collections add a scalar equality filter such as `scope: { site: 'primary' }` to each mapping. Without a scope the whole collection is in scope. Use `locale: 'en'` for a specific locale. For a localized collection, set `locale: '*'` to include translations with distinct checklist entries and editor links.
- Paths start with a slash and support `{slug}` and `{id}`. Map public, top-level fields only. Text and Markdown bodies are supported. Strapi Blocks are converted to text for inspection only. Dynamic zones and relations need their own projection.
- The interactive article audit checks up to 20,000 published entries across five mapped collections per run. A partial result is marked. The audit registers all newly discovered pages in batches. Paid rank tracking remains a separate choice.
- To allow writing, enable Draft & Publish in Strapi and set `drafts: true` on a collection with a text or richtext body. Additional required fields must have defaults or be supplied by the mapping. Set `publish: true` separately to allow releases. Scheduled updates require cron and an existing published entry. A changed draft cancels a pending scheduled update.

## Read-only host integrations

Set `auditOnly: true` to allow local audits and report views while disabling scheduling, provider calls, automatic publish tracking and all other action endpoints. The audit stores its results in the plugin table. Leave network, cron, drafts and publishing disabled.

For dynamic zones or a site relation, a collection can supply a server-side `projection` with Document Service `filters`, `populate` and a synchronous `body(entry)` function returning the public copy as text or Markdown. This replaces `scope`. Use narrow filters and return only intended visible content. For structured writes, supply an explicit draft adapter and enable drafts. A localized writer needs a concrete defaultLocale. beforePublish can enforce host constraints before any release.

A site can also define `async loadInspections(strapi)` to read existing evidence from its CMS. Return `{ current, previous?, note? }` with snapshots in the format below, or `null` if none are available. The admin receives only the normalized comparison and optional display note. An explicit `inventoryFile` takes precedence.

## Index recovery

Configure absolute paths to private server-side JSON files. The latest inspection is sufficient for a snapshot. Add an older file to identify losses and new crawls.

```json
{
  "observedAt": "2026-11-11T00:00:00Z",
  "rows": [
    {
      "url": "https://example.org/blog/guide",
      "state": "available",
      "verdict": "not-indexed",
      "coverage": "Crawled - currently not indexed",
      "lastCrawlTime": "2026-11-10T03:00:00Z",
      "kind": "article",
      "country": "GB"
    }
  ]
}
```

Each file may contain up to 20,000 unique URLs and 32 MiB. Supply canonical URLs on the configured origin without query strings or fragments. Use `indexed`, `not-indexed` or `unknown` for the verdict. Use `state: "unavailable"` when the inspection failed. Missing evidence does not count as a loss. The comparison covers the latest file’s URLs and never requests indexing or changes a page.

## Optional connections and automation

- Set `network: true` for a site to enable outbound requests. Google Search Console and GA4 use a service account with read access to the relevant properties. CrUX and PageSpeed use an API key. Full setup requires Treg and an AI provider. Provider requests may incur charges. Review provider settings and budgets before enabling schedules.
- Set `SEO_AUTOPILOT_KEY` to a stable, randomly generated 32-byte key encoded as 64 hexadecimal characters before saving provider secrets. Keep it in your server secret store and back it up separately. The plugin encrypts saved secret settings with AES-256-GCM. Replacing the key without migrating existing values makes those values unreadable.
- You can supply server-managed settings under each site's `settings` object, for example `gscSiteUrl`, `gscServiceAccount` (a JSON string) and `ga4PropertyId`. Read sensitive values from the server environment. Only configure trusted HTTPS providers. Custom provider origins must be explicitly added to `allowOrigins` without paths or trailing slashes. Redirects are refused.
- **All websites** opens a portfolio with per-engine comparisons, an opportunity list, and a downloadable weekly report. Search totals use the most common matching dates. Comparisons, audits, report imports and reporting schedules respect the selected domains. Treg and email are excluded from bulk actions.
- **Integrations** links selected sites to one existing source per provider. The source must use its own encrypted settings. Changes at the source follow through to linked sites. Restoring local settings removes the reference. Direct Google reporting still needs each site's property IDs. Mailflare requires both hosts to allow the service origin. Custom writing endpoints and host-pinned credentials cannot be shared.
- To give website editors read-only reports, supply an `access(strapi, user)` function returning `"all"` for operators or a list of assigned `{documentId, domain}` pairs. Set `websiteId` to the website document ID and grant the role only `plugin::seo-autopilot.read`. The separate management permission controls all writes.
- Set `manualTreg: true` to keep research manual. Background work and dashboard views cannot call Treg. Run paid checks and collect their results from the workspace. A zero budget does not cap manual spending.
- Set `adminDigests: true` on a scheduled site with network access and a `loadReports` feed to show private weekly digests in Settings. The report uses stored data and refreshes Mondays at 08:00 UTC or on the first visit after a missed run. Email is off by default. Administrators can opt in per site using their own account address. The scheduler rechecks access before delivery and makes at most one attempt per account per week.
- For separately addressed weekly reports through the Strapi email provider, set `useStrapiEmail: true`, `network: true` and a server-managed `settings.digestTo` address. Configure and test the Strapi email provider first. Mailflare can also be configured and takes precedence.
- Enable `cron.enabled` in Strapi’s server configuration and `cron: true` for each participating site. The scheduler uses UTC. Check provider access and publishing policy first. The site's collection permissions remain in effect for automated jobs.

## Development

The Strapi adapter lives in [strapi/](strapi), the original services and React pages in [src/](src), and the SQLite integration tests in [tests/](tests). The build bundles the plugin into server and lazy admin entry points. EmDash packages provide development types only. The editor integration checks saved content and current drafts. SEO tools let administrators request suggestions, apply edits to the open form, compare competitors, and search or generate draft images. Set uploadImages on connected sites to use the Strapi media library. An editorBody adapter can read structured form data and editorPatch can map body changes back to components. Saving and publishing are separate actions.

## Multi-site workspaces

Set discover(strapi) to return a server-side map of website IDs to site configurations during startup and when the selector loads. Use identifySite(strapi, uid, documentId) to scope editor and tracking events. A site can supply loadReports(strapi, view) for measured search totals and page or query tables. Use defaults for editable initial settings and settings for enforced values. Connected sites open on Overview and retain Setup in the header. The selected site controls credentials, stored results and schedules.

See [UPSTREAM.md](UPSTREAM.md) for the original project's background and screenshots. Follow this README for Strapi installation. The upstream [MIT license](LICENSE) and attribution are preserved.

## Search data and provider connections

Each workspace can supply a server-side loadReports adapter for its verified domain. Return Google Search Console and Bing reports with the fields in ReportSummary in strapi/server/config.ts. For the sync view include current and previous page and query rows. Add loadInspections for index status and loadKeywords for monitored search terms, competitors and opportunities. Keep all three callbacks scoped to the selected domain.

When a direct Google service account is absent, the plugin imports the latest worker report and sampled inspections on workspace access. The Pages view also includes published content without traffic. The original engine rows remain available under Search engine reports by URL. Rolling snapshots stay separate from daily Google data.

Use Settings to test Treg and AI connections. Hosts can pin provider settings per site using settings and approve custom HTTPS destinations with allowOrigins. Keep keys on the server. **Crawl with Treg** runs the provider crawl. **Check live pages** reads up to twelve published URLs per click from the selected origin. Opening the workspace only reads local content and the host's saved reports.

A host can provide domain-scoped GA4 and speed results through loadProviders and accept explicit mobile checks through requestSpeed. Return the aggregate shape in src/lib/worker.ts, excluding secrets. Daily analytics and organic landing metrics use the imported window. Direct access takes precedence and enables realtime users. Scheduled plugin tasks never request a new worker speed measurement.
