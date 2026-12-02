/** What the autopilot remembers: the drafts it follows and what it learned from their results. */
import type { PluginContext } from "emdash";
import { updateKv } from "../lib/store";
import type { AutoPost } from "../types";

const POSTS_KEY = "autopilot:posts";
const WEIGHTS_KEY = "autopilot:weights";
const MAX_POSTS = 200;

export const readPosts = async (ctx: PluginContext) => (await ctx.kv.get<AutoPost[]>(POSTS_KEY)) ?? [];

/** Change the list; `apply` may run more than once. */
export const changePosts = (ctx: PluginContext, apply: (posts: AutoPost[]) => AutoPost[]) =>
	updateKv<AutoPost[]>(ctx, POSTS_KEY, [], (posts) => apply(posts).slice(0, MAX_POSTS));

export const patchPost = (ctx: PluginContext, id: string, patch: Partial<AutoPost>) =>
	changePosts(ctx, (posts) => posts.map((post) => (post.id === id ? { ...post, ...patch } : post)));

export const trackDraft = (ctx: PluginContext, post: AutoPost) => changePosts(ctx, (posts) => [post, ...posts]);

export const readWeights = async (ctx: PluginContext) => (await ctx.kv.get<Record<string, number>>(WEIGHTS_KEY)) ?? {};
export const saveWeights = (ctx: PluginContext, weights: Record<string, number>) => ctx.kv.set(WEIGHTS_KEY, weights);

export const emptyPost = (fields: Pick<AutoPost, "id" | "keyword" | "intent" | "gain" | "startedAt">): AutoPost => ({
	...fields,
	state: "writing",
	collection: "",
	entryId: "",
	reasons: [],
	readyAt: "",
	publishedAt: "",
	byAutopilot: false,
	checks: [],
	refreshJobId: "",
	refreshQueued: false,
	refreshApplied: false,
});
