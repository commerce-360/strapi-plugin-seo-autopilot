import { test } from "node:test";
import { inspectUrl, searchAnalytics } from "../src/services/google";
import { loadSettings } from "../src/lib/settings";
import assert from "node:assert/strict";
import knex from "knex";
import { randomBytes } from "node:crypto";
import { collection, table } from "../strapi/server/store";
import { context, settingsFor, httpFor } from "../strapi/server/context";
import { type Config, validate } from "../strapi/server/config";
import { compare } from "../strapi/server/inventory";
import { documents, toText } from "../strapi/server/content";
import { action, view } from "../src/api";
import { createDraft } from "../src/lib/content";
import { recordSpend, currentSpend } from "../src/services/budget";
import { postChecklist } from "../src/ui/post-checklist";
import { duePublications, schedulePublication } from "../strapi/server/publication";
import plugin from "../strapi/server";
import { batch,summary,scopeFor } from "../strapi/server/portfolio";
import {total,rank,combined} from "../strapi/admin/portfolio-data";
import { weekStart, deliverWeekly, weeklyReport, subscribe, subscribers } from "../strapi/server/weekly";
import { scheduler } from "../strapi/server/schedules";

function example(): Config {
	const articles = { uid: "api::article.article", path: "/guides/{slug}", scope: { site: "alpha" } };
	return {
		encryptionKey: randomBytes(32).toString("hex"),
		sites: {
			alpha: { origin: "https://alpha.example", collections: { articles } },
			bravo: {
				origin: "https://bravo.example",
				collections: { articles: { ...articles, scope: { site: "bravo" } } },
			},
		},
	};
}
async function fixture(t: any) {
	const db = knex({ client: "better-sqlite3", connection: { filename: ":memory:" }, useNullAsDefault: true });
	t.after(() => db.destroy());
	await db.schema.createTable(table, (b) => {
		b.string("bucket");
		b.string("identity").unique();
		b.text("payload");
		b.string("revision");
	});
	const config = example();
	const make = (id: string, site: string) => ({
		documentId: id,
		title: "Test page",
		slug: id,
		site,
		body: "[Second](/guides/b)",
		updatedAt: "2026-09-15T15:00:00Z",
		publishedAt: "2026-09-15T15:00:00Z",
		privateNotes: "excluded",
	});
	const entries: any[] = [make("a", "alpha"), make("b", "alpha"), make("c", "bravo")];
	let publishes = 0;
	const strapi: any = {
		db: { connection: db },
		log: { warn() {} },
		contentTypes: {
			"api::article.article": {
				kind: "collectionType",
				options: { draftAndPublish: true },
				attributes: {
					site: { type: "string" },
					title: { type: "string" },
					slug: { type: "uid" },
					body: { type: "richtext" },
					description: { type: "text" },
					privateNotes: { type: "text", private: true },
				},
			},
		},
		documents: () => ({
			findMany: async ({ filters, fields, start, limit }: any) => {
				assert.ok(!fields.includes("privateNotes"));
				return entries
					.filter((row) => row.site === filters.site && row.publishedAt)
					.slice(start, start + limit);
			},
			findFirst: async ({
				filters: {
					$and: [scope, where],
				},
				status,
			}: any) =>
				entries.find(
					(r) =>
						r.site === scope.site &&
						r.documentId === where.documentId &&
						(r.publishedAt || status === "draft"),
				),
			create: async ({ data, status }: any) => {
				assert.equal(status, "draft");
				assert.ok(data.slug);
				const row = { ...data, documentId: "d", updatedAt: "2026-10-03T00:00:01Z", publishedAt: null };
				entries.push(row);
				return row;
			},
			publish: async () => {
				publishes++;
			},
		}),
	};
	const ctx = context(strapi, config, "alpha");
	return { db, config, entries, ctx, strapi, publishes: () => publishes };
}
test("Strapi plugin registers only protected admin routes and a private table", () => {
	const routes = plugin.routes.admin.routes;
	assert.deepEqual(Object.keys(plugin.routes), ["admin"]);
	assert.ok(
		routes.every(
			(r) =>
				r.method === "POST" &&
				r.config.policies.includes("admin::isAuthenticatedAdmin") &&
				r.config.policies.some(
					(p) => typeof p !== "string" && p.config.actions.includes(["/directory","/report"].includes(r.path)?"plugin::seo-autopilot.read":"plugin::seo-autopilot.manage"),
				),
		),
	);
	assert.ok(
		plugin.contentTypes.record.schema.indexes.some((i) => i.type === "unique" && i.columns[0] === "identity"),
	);
	const c = example();
	validate(c);
	c.sites.alpha.origin = "http://alpha.example";
	assert.throws(() => validate(c));
});
test("local audit, checklist, link graph, queue and per-site storage use real upstream services", async (t) => {
	const { ctx, strapi, config } = await fixture(t);
	const audit = await action(ctx, { action_id: "onpage_run" });
	assert.equal(audit.type, "success", audit.message);
	const health: any = await view(ctx, { name: "health" });
	assert.equal(health.summaries.onpage.pages, 2);
	assert.equal(health.summaries.onpage.counts.duplicate_title, 2);
	assert.equal(health.summaries.onpage.counts.description_missing, 2);
	assert.ok(health.links.most.some((r: any) => r.path === "/guides/b"));
	const checks = await postChecklist(ctx, { collection: "articles", entryId: "a" });
	assert.ok(checks.length > 0);
	assert.equal(
		(await action(ctx, { action_id: "list_add", values: { list: "Demo", keyword: "one two" } })).type,
		"success",
	);
	assert.equal((await action(ctx, { action_id: "queue_pause", value: "on" })).type, "success");
	assert.equal(((await view(ctx, { name: "queue" })) as any).queue.paused, true);
	const other = context(strapi, config, "bravo");
	assert.equal(((await view(other, { name: "queue" })) as any).queue.paused, false);
	assert.equal(((await view(other, { name: "health" })) as any).summaries.onpage, null);
	assert.equal((await action(other, { action_id: "onpage_run" })).message, "Checked 1 page(s)");
	const reloaded = context(strapi, config, "alpha");
	assert.equal(((await view(reloaded, { name: "health" })) as any).summaries.onpage.pages, 2);
});
test("keyset isolation, stable pages, conditional writes and spend increments", async (t) => {
	const { db, ctx } = await fixture(t);
	const rows = collection(db, "alpha", "jobs");
	await rows.putMany(Array.from({ length: 115 }, (_, i) => ({ id: String(i), data: { count: i } })));
	const first = await rows.query({ where: { count: { lt: 107 } }, orderBy: { count: "desc" }, limit: 100 });
	assert.equal(first.items[0].data.count, 106);
	assert.equal(
		(await rows.query({ where: { count: { lt: 107 } }, orderBy: { count: "desc" }, cursor: first.cursor }))
			.items.length,
		7,
	);
	const revision = (await rows.getVersioned("10"))!.revision;
	const attempts = await Promise.all([
		rows.compareAndSet("10", revision, {}),
		rows.compareAndSet("10", revision, {}),
	]);
	assert.equal(attempts.filter((a) => a.applied).length, 1);
	await Promise.all([recordSpend(ctx, { usd: 0.02, tokens: 5 }), recordSpend(ctx, { tokens: 7 })]);
	assert.equal((await currentSpend(ctx)).tokens, 12);
	assert.equal((await currentSpend(ctx)).microUsd, 20000);
});
test("credentials are sealed per setting, omitted from views and optional for local work", async (t) => {
	const { db, config, ctx } = await fixture(t);
	const adapter = settingsFor(db, "alpha", config);
	const secret = randomBytes(16).toString("hex");
	await adapter.set("llmApiKey", secret);
	assert.equal(await adapter.get("llmApiKey"), secret);
	assert.equal(JSON.stringify(await db(table)).includes(secret), false);
	const settings: any = await view(ctx, { name: "settings" });
	assert.equal(settings.saved.llmApiKey, true);
	assert.ok(!JSON.stringify(settings).includes(secret));
	assert.equal(await settingsFor(db, "bravo", config).get("llmApiKey"), undefined);
	await assert.rejects(
		settingsFor(db, "bravo", { sites: config.sites }).set("tregToken", secret),
		/encryption/,
	);
	await assert.rejects(adapter.set("trackedCollections", "unmapped"), /configured collections/);
	assert.equal(ctx.http, undefined);
	await assert.rejects(
		httpFor({ ...config.sites.alpha, network: true }).fetch("https://unconfigured.example/"),
		/approved/,
	);
});
test("read-only and cross-site document access, draft creation and publishing gates", async (t) => {
	const { strapi, ctx, config, entries, publishes } = await fixture(t);
	const { content } = documents(strapi, config.sites.alpha);
	assert.equal(await content.get("articles", "c"), null);
	assert.equal((await content.get("articles", "a"))?.data.privateNotes, undefined);
	await assert.rejects(content.get("unknown", "a"));
	await assert.rejects(content.create("articles", { title: "Example" }));
	config.sites.alpha.collections.articles.drafts = true;
	await createDraft(
		ctx,
		"articles",
		{ title: "Draft example", slug: "draft-example", metaDescription: "A sample" } as any,
		[{ type: "paragraph", text: "Draft" }],
	);
	assert.equal(entries.at(-1).site, "alpha");
	assert.equal(entries.at(-1).slug, "draft-example");
	await assert.rejects(content.publish("articles", "d", { _rev: entries.at(-1).updatedAt }));
	config.sites.alpha.collections.articles.publish = true;
	await assert.rejects(content.publish("articles", "d", { _rev: "stale" }));
	await content.publish("articles", "d", { _rev: entries.at(-1).updatedAt });
	assert.equal(publishes(), 1);
});
test("stale and cancelled scheduled publications never release a changed draft", async (t) => {
	const { config, ctx, entries, publishes } = await fixture(t);
	const site = config.sites.alpha;
	const payload = { collection: "articles", id: "a", time: Date.now() + 60000, expected: null };
	await assert.rejects(schedulePublication(ctx, site, payload));
	site.cron = true;
	site.collections.articles.drafts = true;
	site.collections.articles.publish = true;
	await schedulePublication(ctx, site, payload);
	await assert.rejects(schedulePublication(ctx, site, payload));
	const scheduled: any = await ctx.kv.get("strapi:scheduled");
	scheduled["articles:a"].at = "2026-01-01T00:00:00Z";
	await ctx.kv.set("strapi:scheduled", scheduled);
	entries[0].updatedAt = "2027-01-02T00:00:00Z";
	await duePublications(ctx);
	assert.equal(publishes(), 0);
	await schedulePublication(ctx, site, payload);
	await schedulePublication(ctx, site, {
		...payload,
		time: null,
		expected: new Date(payload.time).toISOString(),
	});
	assert.deepEqual(await ctx.kv.get("strapi:scheduled"), {});
});
test("recovery review handles large dynamic inventories, missing evidence and site boundaries", () => {
	const site = example().sites.alpha;
	const rows = Array.from({ length: 1688 }, (_, i) => ({
		url: site.origin + "/directory/" + i,
		verdict: "indexed",
	}));
	const prior = { observedAt: "2026-11-04", rows };
	const current = {
		observedAt: "2026-11-11",
		rows: rows.map((r, i) =>
			i === 0 ? { ...r, verdict: "not-indexed" } : i === 1 ? { ...r, state: "unavailable" } : r,
		),
	};
	const report = compare(site, current, prior);
	assert.equal(report.rows.length, 1688);
	assert.equal(report.rows.filter((r) => r.issue === "Lost indexing").length, 1);
	assert.equal(report.rows.find((r) => r.path === "/directory/1")?.issue, "Missing data");
	assert.throws(() => compare(site, prior, current));
	assert.throws(() => compare(site, { ...current, rows: [rows[0], rows[0]] }));
	assert.throws(() => compare(site, { ...current, rows: [{ url: "https://bravo.example/" }] }));
});
test("Strapi Blocks links and headings survive read-only audit projection", () => {
	assert.equal(
		toText([
			{ type: "heading", level: 2, children: [{ text: "Guide" }] },
			{ type: "paragraph", children: [{ type: "link", url: "/more", children: [{ text: "More" }] }] },
		]),
		"## Guide\n\n[More](/more)",
	);
});
test("invalid host flags, invalid scopes and missing entries fail closed", async (t) => {
	const { config, entries, ctx } = await fixture(t);
	const site = config.sites.alpha;
	assert.throws(() => validate({ sites: { alpha: { ...site, network: "false" as any } } }));
	assert.throws(() =>
		validate({
			sites: {
				alpha: {
					...site,
					collections: { articles: { ...site.collections.articles, scope: { $or: "test" } } },
				},
			},
		}),
	);
	assert.throws(() =>
		validate({
			sites: {
				alpha: { ...site, collections: { articles: { ...site.collections.articles, publish: true } } },
			},
		}),
	);
	assert.throws(() => validate({ sites: { alpha: { ...site, useStrapiEmail: true } } }));
	entries.splice(0);
	const result = await action(ctx, { action_id: "onpage_run" });
	assert.equal(result.type, "error");
	assert.match(result.message, /No published entries/);
	assert.equal(((await view(ctx, { name: "health" })) as any).summaries.onpage, null);
});
test("only an enabled site can use the host mailer, with the configured recipient", async (t) => {
	const { config, strapi, ctx } = await fixture(t);
	const sent: any[] = [];
	strapi.plugin = (id: string) => {
		assert.equal(id, "email");
		return { service: () => ({ send: (message: unknown) => sent.push(message) }) };
	};
	assert.equal(ctx.email, undefined);
	const address = "reports@alpha.example";
	Object.assign(config.sites.alpha, { network: true, useStrapiEmail: true, settings: { digestTo: address } });
	validate(config);
	const c = context(strapi, config, "alpha");
	await c.email!.send({ to: "different@alpha.example", subject: "Daily", text: "Report" });
	assert.deepEqual(sent, [{ to: address, subject: "Daily", text: "Report" }]);
	assert.equal(context(strapi, config, "bravo").email, undefined);
});
test("Google adapters use the selected property and keep provider errors out of the admin", async (t) => {
	const { config, strapi } = await fixture(t);
	const site = config.sites.alpha;
	site.network = true;
	site.settings = { gscSiteUrl: site.origin + "/" };
	const ctx = context(strapi, config, "alpha");
	const s = await loadSettings(ctx);
	const page = site.origin + "/guides/a";
	let calls = 0;
	t.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => {
		assert.equal(init.method, "POST");
		assert.equal(init.redirect, "error");
		const payload = JSON.parse(String(init.body));
		if (++calls === 1) {
			assert.equal(url.origin, "https://www.googleapis.com");
			assert.ok(url.pathname.includes(encodeURIComponent(site.origin + "/")));
			assert.deepEqual(payload.dimensions, ["page"]);
			return Response.json({ rows: [{ keys: [page], clicks: 13 }] });
		}
		assert.equal(url.origin, "https://searchconsole.googleapis.com");
		assert.equal(payload.siteUrl, site.origin + "/");
		assert.equal(payload.inspectionUrl, page);
		if (calls === 2)
			return Response.json({
				inspectionResult: { indexStatusResult: { verdict: "PASS", googleCanonical: page } },
			});
		return new Response("sensitive upstream content", { status: 403 });
	});
	const rows = await searchAnalytics(ctx, s, "mock", {
		startDate: "2026-01-02",
		endDate: "2026-01-04",
		dimensions: ["page"],
	});
	assert.equal(rows[0].clicks, 13);
	const result = await inspectUrl(ctx, s, "mock", page);
	assert.ok(result.indexed);
	assert.equal(result.googleCanonical, page);
	await assert.rejects(
		inspectUrl(ctx, s, "mock", page),
		(e: Error) => e.message.includes("403") && !e.message.includes("sensitive"),
	);
	assert.equal(calls, 3);
});
test("read-only projections use the host's relation filters, body and evidence", async (t) => {
	const { config, strapi } = await fixture(t);
	const site = config.sites.alpha;
	site.auditOnly = true;
	const m = site.collections.articles;
	delete m.scope;
	m.projection = {
		filters: { site: { domain: "alpha.example" } },
		populate: { parts: true },
		body: (row) => String(row.parts),
	};
	site.loadInspections = async () => ({
		current: { observedAt: "2026-12-08", rows: [{ url: site.origin + "/guide", verdict: "indexed" }] },
		note: "Sample",
	});
	validate(config);
	strapi.documents = () => ({
		findMany: async ({ filters, populate, status }: any) => {
			assert.deepEqual(filters, m.projection!.filters);
			assert.ok(populate.parts);
			assert.equal(status, "published");
			return [{ title: "One", documentId: "one", slug: "one", parts: "Public text", privateNotes: "omit" }];
		},
	});
	const { content } = documents(strapi, site);
	const pages = await content.list("articles", {});
	assert.equal(pages.items[0].data.body, "Public text");
	assert.equal(pages.items[0].data.privateNotes, undefined);
	strapi.config = { get: () => config };
	const handlers = plugin.controllers.autopilot({ strapi });
	const http: any = {
		request: { body: { site: "alpha", input: { action_id: "queue_pause" } } },
		set() {},
		forbidden() {
			this.blocked = true;
		},
	};
	await handlers.inventory(http);
	assert.equal(http.body.data.note, "Sample");
	assert.equal(http.body.data.rows[0].now, "Indexed");
	await handlers.action(http);
	assert.equal(http.blocked, true);
	m.drafts = true;
	assert.throws(() => validate(config));
	await assert.rejects(content.create("articles", { title: "Refused" }));
});
test("translations with the same document ID have separate audits and checklists", async (t) => {
	const { config, strapi } = await fixture(t);
	const site = config.sites.alpha;
	site.collections.articles.locale = "*";
	validate(config);
	site.collections.articles.drafts = true;
	assert.throws(() => validate(config));
	site.collections.articles.drafts = false;
	site.auditOnly = true;
	validate(config);
	const docs = ["en", "pt-BR"].map((locale) => ({
		documentId: "a",
		locale,
		site: "alpha",
		title: locale,
		slug: locale,
		publishedAt: "2026-11-08",
	}));
	strapi.documents = () => ({
		findMany: async ({ fields, locale }: any) => {
			assert.equal(locale, "*");
			assert.ok(fields.includes("locale"));
			return docs;
		},
		findFirst: async ({ filters, locale }: any) =>
			docs.find((d) => d.locale === locale && d.documentId === filters.$and[1].documentId),
	});
	const { content } = documents(strapi, site);
	assert.deepEqual(
		(await content.list("articles", {})).items.map((i: any) => i.id),
		["a@en", "a@pt-BR"],
	);
	assert.equal((await content.get("articles", "a@pt-BR"))?.data.title, "pt-BR");
	assert.equal(await content.get("articles", "a"), null);
	strapi.config = { get: () => config };
	const http: any = {
		request: { body: { input: { uid: "api::article.article", documentId: "a", locale: "pt-BR" } } },
		set() {},
	};
	await plugin.controllers.autopilot({ strapi }).editor(http);
	assert.equal(http.body.data.entryId, "a@pt-BR");
});
test("projected article writes use only the selected site, locale and draft revision", async (t) => {
	const { strapi, config } = await fixture(t);
	const site = config.sites.alpha;
	const m = site.collections.articles;
	delete m.scope;
	m.locale = "*";
	m.drafts = true;
	m.publish = true;
	const calls: string[] = [];
	m.projection = {
		filters: { site: "alpha" },
		populate: {},
		body: (row) => String(row.body),
		defaultLocale: "en",
		draft: async (values) => ({ title: values.title, site: "alpha" }),
		beforePublish: async (id, locale) => {
			calls.push(id + "@" + locale);
		},
	};
	validate(config);
	strapi.documents = () => ({
		async findFirst({ filters, locale }: any) {
			assert.deepEqual(filters.$and[0], { site: "alpha" });
			return filters.$and[1].documentId === "example" && ["en", "fr"].includes(locale)
				? { documentId: "example", locale, title: locale, body: "test", updatedAt: "v1" }
				: null;
		},
		async create({ locale, status, data }: any) {
			assert.equal(locale, "en");
			assert.equal(status, "draft");
			assert.equal(data.site, "alpha");
			return { documentId: "example", locale };
		},
		async publish({ documentId, locale }: any) {
			calls.push(documentId + "@" + locale);
		},
	});
	const { content } = documents(strapi, site);
	assert.equal((await content.create("articles", { site: "bravo", title: "Example" }))?.id, "example@en");
	await assert.rejects(content.publish("articles", "example@fr", { _rev: "old" }));
	await assert.rejects(content.publish("articles", "outside@fr", { _rev: "v1" }));
	await assert.rejects(content.publish("articles", "example@*", { _rev: "v1" }));
	await content.publish("articles", "example@fr", { _rev: "v1" });
	assert.deepEqual(calls, ["example@fr", "example@fr"]);
});

test("audits enroll every page on a site larger than the former 200-page cap", async (t) => {
	const { entries, ctx } = await fixture(t);
	for (let i = 0; i < 203; i++) entries.push({ ...entries[0], slug: "item-" + i, documentId: "item-" + i });
	assert.equal((await action(ctx, { action_id: "onpage_run" })).message, "Checked 205 page(s)");
	const data: any = await view(ctx, { name: "performance" });
	assert.equal(data.posts.length, 205);
});

test("worker reports drive native views and retain unsampled pages, scope and previous periods", async (t) => {
	const { config, strapi } = await fixture(t);
	const domain = "https://alpha.example",
		url = domain + "/guides/a";
	const row = { url, clicks: 12, impressions: 345, ctr: 12 / 345, position: 7 };
	const previous = { ...row, clicks: 19 };
	const observedAt = "2026-12-18T01:00:00.000Z";
	const query = "example guide";
	let available = true;
	config.sites.alpha.loadReports = async () => [
		{
			engine: "Google Search Console",
			observedAt,
			availability: available ? "observed" : "unavailable",
			start: "2026-11-18",
			end: "2026-12-15",
			...row,
			pages: [row, { ...row, url: "https://bravo.example/guides/c" }],
			queries: [{ ...row, query }],
			previousPages: [previous],
			previousQueries: [{ ...previous, query }],
		},
	];
	config.sites.alpha.loadInspections = async () => ({
		current: {
			observedAt,
			rows: [
				{ url, verdict: "indexed" },
				{ url: domain + "/guides/b", state: "unavailable" },
			],
		},
	});
	const ctx = context(strapi, config, "alpha");
	assert.equal((await action(ctx, { action_id: "onpage_run" })).type, "success");
	const sync = await action(ctx, { action_id: "sync_now" });
	assert.match(sync.message, /Synced 1 pages and 1 queries/);
	assert.equal(((await view(ctx, { name: "health" })) as any).inspectionSource, "worker");
	const batch = await action(ctx, { action_id: "inspect_batch" });
	assert.match(batch.message, /Imported 1 updated Google inspections/);
	const pages: any = await view(ctx, { name: "sitePages" });
	assert.equal(pages.pages.length, 2);
	assert.equal(pages.pages[0].entry.id, "a");
	assert.equal(pages.pages[0].prevClicks, 19);
	assert.equal(pages.pages[1].measured, false);
	assert.deepEqual(pages.indexed, { yes: 1, no: 0, pending: 1 });
	const home: any = await view(ctx, { name: "home" });
	assert.equal(home.topQueries[0].keyword, query);
	assert.equal(home.gsc, true);
	assert.equal(home.daily.length, 0);
	const ranking: any = await view(ctx, { name: "rankings" });
	assert.equal(ranking.rows[0].clicks, 12);
	assert.equal(((await view(ctx, { name: "performance" })) as any).queries[0].prevClicks, 19);
	assert.equal(
		((await view(ctx, { name: "content" })) as any).items.find((r: any) => r.path === "/guides/a").clicks,
		12,
	);
	available = false;
	await action(ctx, { action_id: "sync_now" });
	assert.equal(((await view(ctx, { name: "performance" })) as any).queries.length, 1);
	assert.equal(((await view(context(strapi, config, "bravo"), { name: "home" })) as any).gsc, false);
});

test("Treg and AI stay required and each check uses its original service", async (t) => {
	const { ctx } = await fixture(t);
	const setup: any = await view(ctx, { name: "setup" });
	const step = setup.steps.find((s: any) => s.id === "connect");
	assert.equal(step.optional, false);
	assert.equal(step.done, false);
	assert.equal(
		(await action(ctx, { action_id: "writer_start", values: { keyword: "example" } })).type,
		"error",
	);
	const observed: string[] = [];
	const fake = randomBytes(12).toString("hex");
	Object.assign(ctx, {
		http: {
			fetch: async (url: string, init: RequestInit) => {
				const host = new URL(url).hostname;
				observed.push(host);
				const headers = new Headers(init.headers);
				if (host === "treg.to" && headers.get("X-Treg-Token") === fake)
					return Response.json({ status_code: 20000, tasks: [] });
				if (host === "api.openai.com" && headers.get("authorization") === "Bearer " + fake)
					return Response.json({
						choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ ok: true }) } }],
					});
				throw new Error("unexpected provider");
			},
		},
	});
	const saved = await action(ctx, {
		action_id: "save_settings",
		values: { llmProvider: "openai", llmApiKey: fake, tregToken: fake },
	});
	assert.equal(saved.type, "success");
	const result = await action(ctx, { action_id: "check_setup" });
	assert.equal(result.checks?.find((c) => c.name === "Treg")?.state, "ok");
	assert.equal(result.checks?.find((c) => c.name === "AI Provider")?.state, "ok");
	assert.deepEqual(observed.sort(), ["api.openai.com", "treg.to"]);
	const after: any = await view(ctx, { name: "setup" });
	assert.equal(after.steps.find((s: any) => s.id === "connect").done, true);
	assert.equal(JSON.stringify(after).includes(fake), false);
	assert.equal(
		(await action(ctx, { action_id: "writer_start", values: { keyword: "example" } })).type,
		"success",
	);
});

test("live HTML and provider crawls are distinct and scoped to the selected domain", async (t) => {
	const { ctx } = await fixture(t);
	const seen: string[] = [];
	Object.assign(ctx, {
		http: {
			fetch: async (url: string) => {
				seen.push(url);
				if (url.endsWith("/a")) return new Response("missing", { status: 404 });
				return new Response(
					'<title>Home</title><meta name="description" content="Guide"><link rel="canonical" href="/guides/b"><h1>Guide</h1><script type="application/ld+json">{}</script><a href="https://bravo.example/">Other</a>',
					{ headers: { "Content-Type": "text/html" } },
				);
			},
		},
	});
	assert.match((await action(ctx, { action_id: "crawl_run" })).message, /Treg/);
	assert.equal(seen.length, 0);
	const result = await action(ctx, { action_id: "published_html" });
	assert.equal(result.type, "info", result.message);
	assert.deepEqual(seen.sort(), ["https://alpha.example/guides/a", "https://alpha.example/guides/b"]);
	const health: any = await view(ctx, { name: "health" });
	assert.equal(health.summaries.crawl.score, 50);
	assert.equal(health.summaries.crawl.counts.page_response, 1);
});

test("worker reports power settings, performance and manual speed checks without forwarding keys", async (t) => {
	const { config, strapi } = await fixture(t);
	const observedAt = new Date().toISOString();
	const site = config.sites.alpha;
	const queued: string[] = [];
	site.requestSpeed = async (url) => {
		queued.push(url);
		return "Queued";
	};
	site.network = true;
	site.loadProviders = async () => ({
		observedAt,
		analyticsAt: observedAt,
		analyticsStatus: "measured",
		speedConnected: true,
		analytics: {
			property: "34",
			daily: [{ date: "2026-11-20", views: 54 }],
			landings: [{ path: "/guides/a", keyEvents: 2, engagementRate: 0.75, sessions: 3 }],
		},
		speed: {
			observedAt,
			url: site.origin + "/guides/a",
			vitals: { source: "lab", score: 95, inp: null, lcp: 3100, cls: 0.1 },
		},
	});
	const ctx = context(strapi, config, "alpha");
	await action(ctx, { action_id: "onpage_run" });
	const settings: any = await view(ctx, { name: "settings" });
	assert.equal(settings.values.analyticsDate, observedAt);
	assert.equal(settings.saved.pagespeedKey, false);
	const status: any = await view(ctx, { name: "health" });
	assert.match(status.summaries.speed.note, /95\/100/);
	assert.equal(status.summaries.speed.counts.slow_lcp, 1);
	const perf: any = await view(ctx, { name: "performance" });
	assert.equal(perf.ga4, true);
	assert.equal(perf.views[0].views, 54);
	assert.equal(perf.landingMetrics[0].sessions, 3);
	const { speedStep } = await import("../src/services/health");
	await speedStep(ctx);
	assert.equal(queued.length, 0);
	const request = await action(ctx, { action_id: "speed_run" });
	assert.equal(request.message, "Queued");
	assert.deepEqual(queued, [site.origin + "/guides/b"]);
	assert.equal(((await view(context(strapi, config, "bravo"), { name: "performance" })) as any).ga4, false);
});

test("manual research blocks background requests and leaves on-demand Treg available", async (t) => {
	const { config, strapi } = await fixture(t);
	const site = config.sites.alpha;
	Object.assign(site, { network: true, cron: true, manualTreg: true });
	const calls = t.mock.method(globalThis, "fetch", async () => new Response("{}"));
	const url = "https://treg.to/call/dataforseo/";
	for (const method of ["POST", "GET"]) {
		await assert.rejects(httpFor(site, true).fetch(url, { method }), /manually/);
	}
	const tasks: Record<string, any> = {};
	strapi.cron = { add: (jobs: object) => Object.assign(tasks, jobs), jobs: [] };
	const timer = scheduler(strapi, config);
	await timer.start();
	for (const name of ["ranks", "crawl", "keywords", "prompts", "backlinks", "queueResearch"]) {
		await tasks["seo-autopilot:alpha:" + name].task();
		assert.equal(await collection(strapi.db.connection, "alpha", "leases").get(name), null);
	}
	assert.equal(calls.mock.callCount(), 0);
	await httpFor(site).fetch(url, { method: "POST" });
	assert.equal(calls.mock.callCount(), 1);
});

test("weekly summaries use observed property totals once per week and keep email off by default", async (t) => {
	const { config, strapi } = await fixture(t);
	const site = config.sites.alpha;
	site.adminDigests = true;
	assert.throws(() => validate(config));
	let reads = 0;
	Object.assign(site, {
		network: true, cron: true, manualTreg: true,
		loadReports: async () => {
			reads++;
			return [
				{ engine: "Google Search Console", availability: "observed", start: "2026-11-20", end: "2026-12-18", clicks: 12, impressions: 120, ctr: 0.1, position: 4 },
				{ engine: "Bing", availability: "unavailable", clicks: 0, impressions: 0 },
			];
		},
		loadProviders: async () => ({
			analytics: { daily: [{ date: "2026-12-18", views: 15 }] },
			speed: { observedAt: "2026-12-14T12:00:00Z", vitals: { score: 93, lcp: 1800, cls: 0.01 } },
		}),
	});
	validate(config);
	const ctx = context(strapi, config, "alpha", undefined, true);
	const at = new Date("2026-12-21T08:00:01Z");
	assert.equal(weekStart(new Date("2026-12-21T07:59:59Z")), "2026-12-14");
	assert.equal(weekStart(at), "2026-12-21");
	const network = t.mock.method(globalThis, "fetch", async () => new Response("{}"));
	const email = t.mock.fn();
	strapi.plugin = () => ({ service: () => ({ send: email }) });
	await deliverWeekly(strapi, "alpha", site, ctx, at);
	const report = await weeklyReport(strapi, site, ctx, at);
	assert.equal(reads, 1);
	assert.match(report.text, /alpha.example/);
	assert.match(report.text, /12 clicks · 120 impressions · 10.0% CTR/);
	assert.doesNotMatch(report.text, /Bing|No Search Console/);
	assert.match(report.text, /15 page views/);
	assert.match(report.text, /Score 93/);
	assert.equal(await context(strapi, config, "bravo").kv.get("strapi:weekly"), null);
	await weeklyReport(strapi, site, ctx, new Date("2026-12-28T08:00:00Z"));
	assert.equal(reads, 2);
	assert.equal(network.mock.callCount(), 0);
	assert.equal(email.mock.callCount(), 0);
});

test("weekly opt-in is per admin and site, rechecks permissions and claims at most one delivery", async (t) => {
	const { config, strapi, ctx } = await fixture(t);
	const site = config.sites.alpha;
	Object.assign(site, { network: true, cron: true, adminDigests: true, loadReports: async () => [] });
	strapi.config = { get: () => config };
	const handlers = plugin.controllers.autopilot({ strapi });
	const http: any = {
		request: { body: { site: "alpha", input: { action_id: "subscribe_weekly", values: { id: 6 } } } },
		set() {}, forbidden() { this.blocked = true; },
	};
	await handlers.action(http);
	assert.ok(http.blocked);
	http.state = { user: { id: 7, isActive: true, email: "admin@example.test" } };
	await handlers.action(http);
	const subscriptions = subscribers(strapi, "alpha");
	assert.ok(await subscriptions.get("7"));
	assert.equal(await subscriptions.get("6"), null);
	assert.equal(await subscribers(strapi, "bravo").get("7"), null);
	await subscribe(strapi, "alpha", 8, true);
	await subscribe(strapi, "alpha", 9, true);
	await subscribe(strapi, "alpha", 9, false);
	strapi.db.query = () => ({ findOne: async ({ where }: any) => ({ ...where, email: where.id + "@example.test" }) });
	strapi.service = () => ({ engine: { generateUserAbility: async (user: any) => ({ can: () => user.id !== 8 }) } });
	const sent: string[] = [];
	strapi.plugin = () => ({ service: () => ({ send: ({ to }: any) => sent.push(to) }) });
	const run = (date: string) => deliverWeekly(strapi, "alpha", site, ctx, new Date(date));
	await run("2099-01-05T07:00:00Z");
	assert.deepEqual(sent, []);
	await run("2099-01-05T08:00:00Z");
	await run("2099-01-05T08:00:20Z");
	assert.deepEqual(sent, ["7@example.test"]);
	assert.equal(await subscriptions.get("8"), null);
	http.request.body.input.action_id = "unsubscribe_weekly";
	await handlers.action(http);
	await run("2099-01-12T08:00:00Z");
	assert.deepEqual(sent, ["7@example.test"]);
});

test("assigned readers never receive other domains, provider credentials or management operations",async t=>{
 const {strapi,config}=await fixture(t);
 Object.assign(config.sites.alpha,{websiteId:"a",network:true,settings:{tregToken:"hidden"}});
 config.sites.bravo.websiteId="b";
 config.access=async()=>[{domain:"alpha.example",documentId:"a"},{domain:"bravo.example",documentId:"other"}];
 const {sites}=await scopeFor(strapi,config,{});
 assert.deepEqual(Object.keys(sites),["alpha"]);
 strapi.config={get:()=>config};
 const api=plugin.controllers.autopilot({strapi});
 const http:any={state:{user:{id:9}},set(){},request:{body:{site:"alpha",input:{section:"overview"}}},forbidden(){this.blocked=true}};
 await api.directory(http);
 assert.equal(http.body.data.length,1);
 await api.report(http);
 assert.equal(http.body.data.id,"alpha");
 assert.equal(http.body.data.integrations,null);
 assert.doesNotMatch(JSON.stringify(http.body),/hidden|bravo/);
 for(const route of ["summary","sites","view","tools","editor","action","inventory","batch","schedule","checklist"]){
  http.blocked=false;await api[route](http);assert.ok(http.blocked,route);
 }
 config.access=async()=>[];
 http.blocked=false;
 await api.report(http);
 assert.ok(http.blocked);
});

test("one encrypted source drives only selected connections, with explicit restoration and host locks",async t=>{
 const {config,db,strapi}=await fixture(t);
 for(const site of Object.values(config.sites))Object.assign(site,{network:true,manualTreg:true});
 const a=settingsFor(db,"alpha",config),b=settingsFor(db,"bravo",config);
 await a.set("tregToken","first-source");await b.set("tregToken","local-token");
 const connect={operation:"connect",ids:["bravo"],provider:"treg",source:"alpha"};
 await batch(strapi,config,connect);
 assert.equal(await b.get("tregToken"),"first-source");
 await a.set("tregToken","replacement");
 assert.equal(await b.get("tregToken"),"replacement");
 const info=await summary(strapi,config,"bravo",context(strapi,config,"bravo"),true);
 assert.equal(info.integrations?.links.treg,"alpha");
 assert.doesNotMatch(JSON.stringify(info),/first-source|replacement|local-token/);
 assert.doesNotMatch(JSON.stringify(await db(table).select("payload")),/first-source|replacement|local-token/);
 await assert.rejects(batch(strapi,config,{...connect,ids:["bravo","missing"]}));
 config.sites.alpha.websiteId="changed";
 assert.equal(await b.get("tregToken"),"");
 await batch(strapi,config,{...connect,source:null});
 assert.equal(await b.get("tregToken"),"local-token");
 config.sites.bravo.settings={tregToken:"locked"};
 await assert.rejects(batch(strapi,config,connect));
 assert.equal(await b.get("tregToken"),"locked");
});

test("bulk refresh and audits stay local, schedules only change selected domains",async t=>{
 const {config,strapi}=await fixture(t);
 const network=t.mock.method(globalThis,"fetch",async()=>new Response("{}"));
 for(const site of Object.values(config.sites))Object.assign(site,{network:true,cron:true,manualTreg:true,loadReports:async()=>[]});
 const calls:string[]=[];
 const schedule=(id:string)=>({list:async()=>[],schedule:async(name:string,{schedule}:any)=>calls.push(id+":"+name+":"+schedule)});
 const plan={ids:["alpha"],operation:"schedule",frequency:"weekly",weekday:3,hour:4};
 await assert.rejects(batch(strapi,config,{...plan,hour:25},schedule));
 await assert.rejects(batch(strapi,config,{...plan,operation:"numbers_run"},schedule));
 await assert.rejects(batch(strapi,config,{...plan,ids:["alpha","unknown"]},schedule));
 assert.equal(calls.length,0);
 assert.equal((await batch(strapi,config,plan,schedule))[0].ok,true);
 assert.ok(calls.includes("alpha:audit:0 4 * * 3"));
 assert.equal(await context(strapi,config,"bravo").settings.get("numbersHour"),undefined);
 for(const operation of ["audit","refresh"]){
 const results=await batch(strapi,config,{ids:["alpha","bravo"],operation});
 assert.deepEqual(results.map(r=>r.ok),[true,true]);
 }
 assert.equal(network.mock.callCount(),0);
});

test("portfolio groups matching windows, ranks across sites and never merges stale weekly data",()=>{
 const item=(start:string,clicks:number)=>({search:[{start,end:"2026-12-21",engine:"Google",clicks,impressions:12}]}) as any;
 const t=total([item("11",4),item("10",8),item("11",0)],"Google");
 assert.equal(t.count,2);assert.equal(t.clicks,4);assert.equal(t.impressions,24);
 assert.equal(total([],"Bing"),undefined);
 assert.deepEqual(rank([{gain:5},{gain:null},{gain:20}] as any).map(x=>x.gain),[20,5,null]);
 const report=combined([{domain:"alpha",report:{week:"2026-12-21",generatedAt:"",text:"current",declining:3,unindexed:1}},{domain:"bravo",report:{week:"2026-12-14",generatedAt:"",text:"expired"}}]);
 assert.equal(report?.included.length,1);
 assert.match(report!.overview,/3 pages with declining traffic/);
 assert.match(report!.text,/current/);assert.doesNotMatch(report!.text,/expired/);
});
