import { definePlugin, type PluginDefinition, type PluginContext } from "emdash";
import { action, view } from "./api";
import { loadSettings } from "./lib/settings";
import { now, store } from "./lib/store";
import * as meta from "./manifest";
import { runTask } from "./services/scheduler";
import { ensureSchedules } from "./services/schedules";
import { postInfo, register } from "./services/register";
import { editorPanel, type PanelInput } from "./ui/editor-panel";
import { postChecklist } from "./ui/post-checklist";

const definition: PluginDefinition = {
	id: meta.ID,
	displayName: meta.NAME,
	description: meta.DESCRIPTION,
	version: meta.VERSION,
	capabilities: [...meta.CAPABILITIES],
	storage: meta.STORAGE,
	admin: {
		pages: meta.PAGES,
		editorPanels: meta.EDITOR_PANELS,
		settingsSchema: { ...meta.SETTINGS_SCHEMA } as unknown as NonNullable<PluginDefinition["admin"]>["settingsSchema"],
	},
	hooks: {
		"plugin:install": async (_event: unknown, ctx: PluginContext) => ensureSchedules(ctx),
		"plugin:activate": async (_event: unknown, ctx: PluginContext) => ensureSchedules(ctx),

		"content:afterPublish": async (event, ctx) => {
			const { trackedCollections } = await loadSettings(ctx);
			if (!trackedCollections.includes(event.collection)) return;
			await register(ctx, event.collection, postInfo(event.content));
		},

		/** Only refreshes posts that are already tracked. */
		"content:afterSave": async (event, ctx) => {
			const post = postInfo(event.content);
			if (!post.id) return;
			const { tracked } = store(ctx);
			const key = `${event.collection}:${post.id}`;
			const existing = await tracked.get(key);
			if (!existing) return;
			await tracked.put(key, { ...existing, title: post.title || existing.title, contentChangedAt: now() });
		},

		cron: {
			timeout: 29_000,
			handler: async (event, ctx) => runTask(ctx, event.name),
		},
	},

	routes: {
		view: { permission: "plugins:manage", handler: async (ctx) => view(ctx, ctx.input) },
		action: { permission: "plugins:manage", handler: async (ctx) => action(ctx, ctx.input) },
		"post-checklist": { permission: "content:edit_any", handler: async (ctx) => postChecklist(ctx, ctx.input) },
		// Runs billed API calls, so it needs edit rights on any entry.
		"editor-panel": {
			permission: "content:edit_any",
			handler: async (ctx) => editorPanel(ctx, ctx.input as PanelInput, ctx.ui),
		},
	},
};

export function createPlugin() {
	return definePlugin(definition);
}

export default createPlugin;
