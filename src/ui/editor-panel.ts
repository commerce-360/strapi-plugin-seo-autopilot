/**
 * Saved-entry sidebar panel: search performance, content score, competitor diff,
 * title rewrites and internal links. Model and API calls are separate clicks so each stays short.
 * Patches only change the open editor form; the editor reviews and saves.
 */
import type { Block, BlockResponse, EditorDraftPatchOperation, EditorDraftSnapshot, PluginUiContext } from "@emdash-cms/blocks/server";
import type { PluginContext } from "emdash";
import { appendBlocks, bodyToText, hasHeading, insertLink } from "../lib/blocks";
import { BODY_FIELDS, entryPath, getEntry, SUMMARY_FIELDS } from "../lib/content";
import { readImageMarkers } from "../lib/draft-image-markers";
import type { DraftImage, DraftImagePlaceholder, DraftImageSearch, TregImageSearchCache } from "../lib/draft-image-types";
import { isLowCtr, number, pagePath, percent, position } from "../lib/format";
import { errorMessage } from "../lib/http";
import { bodyLinks, coverage, internalPath } from "../lib/links";
import { replaceDraftImage } from "../lib/replace-draft-image";
import { loadSettings } from "../lib/settings";
import { now, store } from "../lib/store";
import { competitorUrls, pageOutlines, searchTregImages, serp } from "../services/treg";
import { getCommonsImage, searchCommonsImages } from "../services/commons-images";
import { generateDraftImage, imageGenerationReady } from "../services/image-generation";
import { rewriteTitles, suggestLinks, type LinkSuggestion, type Rewrite } from "../services/editor";
import { LINKS_KEY } from "../services/health";
import { analyzePost } from "../services/learning-loop";
import { pageId } from "../services/sync";
import type { LinkNode, PageOutline, PageSnapshot, Proposal, Serp } from "../types";
import { banner, clip, context } from "./blocks";
import { draftImageControls } from "./draft-images";

export interface PanelInput {
	type: string;
	action_id?: string;
	value?: unknown;
	values?: Record<string, unknown>;
	draft?: EditorDraftSnapshot;
}

interface Competitors {
	keyword: string;
	fetchedAt: string;
	serp: Serp;
	pages: PageOutline[];
}

/** Model output kept between clicks. */
interface Suggestions {
	rewrites?: Rewrite[];
	links?: LinkSuggestion[];
}

interface State {
	keyword: string;
	performance: PageSnapshot | null;
	competitors: Competitors | null;
	proposal: Proposal | null;
	suggestions: Suggestions;
	/** Body of the open draft, or the saved entry on first load. */
	body: string;
}

function performanceStrip(page: PageSnapshot | null): Block[] {
	if (!page) return [context("No Search Console data for this page yet.")];
	const blocks: Block[] = [
		{
			type: "fields",
			fields: [
				{ label: "Clicks (28d)", value: `${number(page.clicks)}${page.change === null ? "" : ` (${page.change > 0 ? "+" : ""}${page.change}%)`}` },
				{ label: "Impressions", value: number(page.impressions) },
				{ label: "CTR", value: percent(page.ctr) },
				{ label: "Position", value: position(page.position) },
			],
		},
	];
	if (page.queries.length) {
		blocks.push(
			context(clip(`Top queries: ${page.queries.slice(0, 5).map((q) => `${q.query} (${position(q.position)}, ${q.clicks} clicks)`).join(" · ")}`, 600)),
		);
	}
	if (isLowCtr(page)) blocks.push(banner("Low click-through rate", "Try a new title and description below.", "alert"));
	return blocks;
}

function render({ keyword, performance, competitors, proposal, suggestions, body }: State): Block[] {
	const blocks: Block[] = [
		...performanceStrip(performance),
		{ type: "actions", elements: [
			{ type: "button", action_id: "rewrite", label: "Rewrite title / description" },
			{ type: "button", action_id: "links", label: "Suggest internal links" },
		] },
		context("The two buttons above, and Analyze below, send your unsaved title, description or body to your LLM provider."),
	];
	suggestions.rewrites?.forEach((option, index) => {
		blocks.push(
			{ type: "section", text: clip(`${option.title}\n${option.description}`, 400), accessory: { type: "button", action_id: "apply_rewrite", label: "Apply", value: String(index) } },
		);
	});
	suggestions.links?.forEach((link, index) => {
		blocks.push({
			type: "section",
			text: clip(`"${link.anchor}" → ${link.title} (${link.url})`, 400),
			accessory: { type: "button", action_id: "apply_link", label: "Insert", value: String(index) },
		});
	});
	blocks.push(
		{ type: "divider" },
		{
			type: "form",
			block_id: "diff",
			fields: [{ type: "text_input", action_id: "keyword", label: "Target keyword", initial_value: keyword }],
			submit: { label: "1. Run On-Page Competitor Diff", action_id: "fetch_competitors" },
		},
	);
	if (competitors) {
		const headings = competitors.pages.flatMap((p) => p.headings.filter((h) => h.level > 1).map((h) => h.text));
		const score = coverage(body, headings);
		if (score.score !== null) {
			blocks.push({ type: "fields", fields: [{ label: "Content score", value: `${score.score} / 100` }] });
			if (score.missing.length) blocks.push(context(clip(`Not covered: ${score.missing.slice(0, 12).join(" | ")}`, 600)));
		}
		for (const page of competitors.pages) {
			blocks.push(
				context(clip(`${page.url} · ${page.wordCount ?? "?"} words · ${page.headings.filter((h) => h.level === 2).map((h) => h.text).join(" | ")}`, 600)),
			);
		}
		blocks.push({
			type: "actions",
			elements: [{ type: "button", action_id: "analyze", label: "2. Analyze gaps", style: "primary" }],
		});
	}
	if (!proposal) return blocks;
	blocks.push({ type: "divider" }, { type: "header", text: "Proposal" }, context(`For "${proposal.keyword}", ${proposal.createdAt.slice(0, 10)}`));
	if (proposal.summary) blocks.push({ type: "section", text: clip(proposal.summary, 2000) });
	proposal.missing.forEach((item, index) => {
		blocks.push({
			type: "section",
			text: clip(`${item.heading}\n${item.reason}`, 1000),
			accessory: { type: "button", action_id: "apply_section", label: "Add section", value: String(index) },
		});
	});
	for (const item of proposal.outdated) blocks.push(context(clip(`Review "${item.section}": ${item.reason}`, 600)));
	if (proposal.title) {
		blocks.push({
			type: "section",
			text: `Title: ${proposal.title}`,
			accessory: { type: "button", action_id: "apply_title", label: "Apply title" },
		});
	}
	if (proposal.metaDescription) {
		blocks.push({
			type: "section",
			text: `Description: ${proposal.metaDescription}`,
			accessory: { type: "button", action_id: "apply_description", label: "Apply description" },
		});
	}
	return blocks;
}

function draftFields(draft: EditorDraftSnapshot) {
	const body = draft.fieldDefinitions.find(
		(f) => BODY_FIELDS.includes(f.slug) && (f.type === "portableText" || f.type === "text"),
	);
	const summary = draft.fieldDefinitions.find((f) => SUMMARY_FIELDS.includes(f.slug));
	const title = draft.fieldDefinitions.find((f) => f.slug === "title");
	return { body, summary, title };
}

function patchFor(action: string, value: unknown, state: State, draft: EditorDraftSnapshot): EditorDraftPatchOperation[] | string {
	const { body, summary, title } = draftFields(draft);
	const index = Number(value);
	if (action === "apply_rewrite") {
		const option = state.suggestions.rewrites?.[index];
		if (!option) return "That suggestion is no longer available";
		const operations: EditorDraftPatchOperation[] = [];
		if (title) operations.push({ op: "set", field: title.slug, value: option.title });
		if (summary) operations.push({ op: "set", field: summary.slug, value: option.description });
		return operations.length ? operations : "This entry has no title or description field";
	}
	if (action === "apply_title") {
		if (!state.proposal || !title) return "This entry has no title field";
		return [{ op: "set", field: title.slug, value: state.proposal.title }];
	}
	if (action === "apply_description") {
		if (!state.proposal || !summary) return "This entry has no description or excerpt field";
		return [{ op: "set", field: summary.slug, value: state.proposal.metaDescription }];
	}
	if (!body) return "This entry has no editable body field";
	const current = draft.fields[body.slug];
	if (action === "apply_link") {
		const link = state.suggestions.links?.[index];
		if (!link) return "That suggestion is no longer available";
		const next = insertLink(current, link.anchor, link.url);
		return next === null ? "That phrase is not in the text any more, or is already linked" : [{ op: "set", field: body.slug, value: next }];
	}
	const item = state.proposal?.missing[index];
	if (action !== "apply_section" || !item) return "That suggestion is no longer available";
	if (hasHeading(current, item.heading)) return "That section is already in the draft";
	const blocks = item.blocks.some((b) => b.type === "heading")
		? item.blocks
		: [{ type: "heading" as const, level: 2 as const, text: item.heading }, ...item.blocks];
	return [{ op: "set", field: body.slug, value: appendBlocks(current, blocks, body.type === "portableText" ? "portableText" : "text") }];
}

export async function editorPanel(
	ctx: PluginContext,
	input: PanelInput,
	ui: PluginUiContext | undefined,
): Promise<BlockResponse> {
	const entry = (ui as { entry?: { collection: string; id: string } } | undefined)?.entry;
	if (!entry) return { blocks: [banner("Save the entry first", undefined, "alert")] };
	const postKey = `${entry.collection}:${entry.id}`;
	const db = store(ctx);
	const cacheKey = `competitors:${postKey}`;
	const suggestKey = `suggestions:${postKey}`;
	const [competitors, proposal, tracked, suggestions, saved, schema, imageSettings] = await Promise.all([
		ctx.kv.get<Competitors>(cacheKey),
		db.proposals.get(postKey),
		db.tracked.get(postKey),
		ctx.kv.get<Suggestions>(suggestKey),
		getEntry(ctx, entry.collection, entry.id),
		ctx.schema!.getCollection(entry.collection),
		loadSettings(ctx),
	]);
	const path = tracked ? pagePath(tracked.url) : entryPath(schema ?? { slug: entry.collection, urlPattern: null }, saved);
	const { draft } = input;
	const fields = draft ? draftFields(draft) : null;
	const bodyValue = draft && fields?.body ? draft.fields[fields.body.slug] : saved.data[BODY_FIELDS.find((f) => saved.data[f] !== undefined) ?? "body"];
	const state: State = {
		keyword: competitors?.keyword || tracked?.keyword || (saved.slug ?? "").replace(/-/g, " "),
		performance: await db.pages.get(pageId(path)),
		competitors,
		proposal,
		suggestions: suggestions ?? {},
		body: bodyToText(bodyValue),
	};
	const canGenerate = imageGenerationReady(imageSettings);
	const view = (extra: Partial<BlockResponse> = {}, search?: DraftImageSearch): BlockResponse => ({
		blocks: [...draftImageControls(state.body, canGenerate, search), ...render(state)],
		...extra,
	});
	const toast = (type: "success" | "error" | "info", message: string) => view({ toast: { type, message } });
	const keep = async (next: Suggestions) => {
		state.suggestions = next;
		await ctx.kv.set(suggestKey, next);
	};

	try {
		if (input.type === "panel_load") return view();
		if (input.action_id === "fetch_competitors") {
			const keyword = String(input.values?.keyword ?? "").trim().slice(0, 200);
			if (!keyword) return toast("info", "Enter a target keyword");
			const s = await loadSettings(ctx);
			const results = await serp(ctx, s, keyword);
			const pages = await pageOutlines(ctx, s, competitorUrls(results, s));
			state.keyword = keyword;
			state.competitors = { keyword, fetchedAt: now(), serp: results, pages };
			await ctx.kv.set(cacheKey, state.competitors);
			// Keep rank tracking on the keyword the editor chose.
			if (tracked && tracked.keyword !== keyword) {
				await db.tracked.put(postKey, { ...tracked, keyword, keywordManual: true, history: [], position: null, delta7: null, delta30: null, taskId: "", lastCheckedAt: "" });
			}
			return toast("success", "Competitors loaded");
		}

		if (!draft || !fields) return toast("error", "The editor did not send the draft. Save and try again.");
		const { body, summary, title } = fields;
		const titleText = String((title && draft.fields[title.slug]) ?? "");
		const description = String((summary && draft.fields[summary.slug]) ?? "");
		const applyImage = (marker: DraftImagePlaceholder, image: DraftImage) => {
			if (!body) return toast("info", "This entry has no body field");
			const next = replaceDraftImage(draft.fields[body.slug], marker, image);
			if (next === null) return toast("info", "The placeholder must be on its own line in the draft");
			state.body = bodyToText(next);
			return view({ patch: { type: "editor-draft-patch", operations: [{ op: "set", field: body.slug, value: next }] } });
		};

		if (input.action_id?.startsWith("search_image_")) {
			const id = input.action_id.slice("search_image_".length);
			if (!body || !readImageMarkers(state.body).some((marker) => marker.id === id)) return toast("info", "That image placeholder is no longer in the draft");
			const query = String(input.values?.image_query ?? "").trim().slice(0, 200);
			if (!query) return toast("info", "Enter an image search");
			if (input.values?.image_search_provider === "treg") {
				const images = await searchTregImages(ctx, imageSettings, query);
				const token = crypto.randomUUID();
				await ctx.kv.set(`treg-image-search:${postKey}:${id}`, { token, expiresAt: Date.now() + 30 * 60_000, images } satisfies TregImageSearchCache);
				return view({}, { id, query, provider: "treg", images: images.map((image, index) => ({ id: `${token}:${index}`, image })) });
			}
			const images = await searchCommonsImages(ctx, query);
			return view({}, { id, query, provider: "commons", images: images.map((image) => ({ id: String(image.pageId), image })) });
		}
		if (input.action_id === "insert_draft_image") {
			const [id, provider, imageId, index] = String(input.value ?? "").split(":");
			const marker = readImageMarkers(state.body).find((item) => item.id === id);
			if (!body || !marker || !imageId) return toast("info", "That image placeholder is no longer in the draft");
			if (provider === "treg") {
				const cached = await ctx.kv.get<TregImageSearchCache>(`treg-image-search:${postKey}:${id}`);
				const image = cached?.token === imageId && cached.expiresAt > Date.now() ? cached.images[Number(index)] : undefined;
				return image ? applyImage(marker, image) : toast("info", "This image search expired. Search again to use an image.");
			}
			const image = provider === "commons" ? await getCommonsImage(ctx, imageId) : undefined;
			return image ? applyImage(marker, image) : toast("info", "That image is no longer available with a supported license");
		}
		if (input.action_id === "generate_draft_image") {
			const marker = readImageMarkers(state.body).find((item) => item.id === input.value);
			if (!body || !marker) return toast("info", "That image placeholder is no longer in the draft");
			const { mediaId, url } = await generateDraftImage(ctx, imageSettings, postKey, marker.id, marker.text);
			return applyImage(marker, { src: url, mediaId, title: marker.text });
		}

		if (input.action_id === "rewrite") {
			const rewrites = await rewriteTitles(ctx, await loadSettings(ctx), {
				title: titleText,
				description,
				queries: state.performance?.queries ?? (state.keyword ? [{ query: state.keyword, clicks: 0, impressions: 0, position: 0 }] : []),
			});
			await keep({ ...state.suggestions, rewrites });
			return toast("success", "Title options ready");
		}
		if (input.action_id === "links") {
			if (!body) return toast("error", "This entry has no body field");
			const [s, nodes] = await Promise.all([loadSettings(ctx), ctx.kv.get<LinkNode[]>(LINKS_KEY)]);
			const linked = new Set(bodyLinks(draft.fields[body.slug]).map((href) => internalPath(href, s.targetDomain)));
			const pages = (nodes ?? []).filter((n) => n.path !== path && !linked.has(n.path));
			if (!pages.length) return toast("info", "Run the on-page check on the Audit page first, so there are pages to link to");
			const links = await suggestLinks(ctx, s, { body: state.body, pages });
			await keep({ ...state.suggestions, links });
			return toast(links.length ? "success" : "info", links.length ? "Link suggestions ready" : "No good link found");
		}
		if (input.action_id === "analyze") {
			if (!state.competitors) return toast("info", "Run the competitor diff first");
			if (!body) return toast("error", "This entry has no body field");
			state.proposal = await analyzePost(ctx, await loadSettings(ctx), {
				postKey,
				keyword: state.competitors.keyword,
				title: titleText,
				description,
				body: state.body,
				serp: state.competitors.serp,
				pages: state.competitors.pages,
			});
			return toast("success", "Proposal ready");
		}
		if (input.action_id?.startsWith("apply_")) {
			const operations = patchFor(input.action_id, input.value, state, draft);
			if (typeof operations === "string") return toast("info", operations);
			return view({ patch: { type: "editor-draft-patch", operations } });
		}
		return view();
	} catch (error) {
		return toast("error", errorMessage(error).slice(0, 300));
	}
}
