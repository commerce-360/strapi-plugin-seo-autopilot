/** The setup guide: which steps are complete, and which the user moved past. */
import type { PluginContext } from "emdash";
import { loadSettings } from "../lib/settings";
import { now, store, updateKv } from "../lib/store";
import type { Step, StepId } from "../views";
import { hasDataForSeo } from "./dataforseo";
import { gscEnabled } from "./google";
import { listCompetitors } from "./insights";
import { getProfile } from "./profile";

const SETUP_KEY = "setup";

export interface SetupState {
	/** Steps the user skipped or confirmed with Continue. */
	passed: StepId[];
	/** Empty until the guide is finished once. Overview opens the guide until then. */
	finishedAt: string;
	/** Set by Exit, which also stops Overview opening the guide. */
	exitedAt?: string;
}

const EMPTY: SetupState = { passed: [], finishedAt: "" };

export const readSetup = async (ctx: PluginContext) => (await ctx.kv.get<SetupState>(SETUP_KEY)) ?? EMPTY;

const STEPS: { id: StepId; label: string; optional: boolean }[] = [
	{ id: "connect", label: "Connect services", optional: false },
	{ id: "google", label: "Connect Google", optional: true },
	{ id: "analyze", label: "Run analysis", optional: false },
	{ id: "review", label: "Review results", optional: false },
	{ id: "competitors", label: "Competitors", optional: true },
	{ id: "track", label: "Keywords to track", optional: true },
];

export async function passStep(ctx: PluginContext, value: string): Promise<void> {
	const step = STEPS.find((s) => s.id === value);
	if (!step) throw new Error("Unknown setup step");
	await updateKv<SetupState>(ctx, SETUP_KEY, EMPTY, (state) =>
		state.passed.includes(step.id) ? state : { ...state, passed: [...state.passed, step.id] },
	);
}

export const finishSetup = (ctx: PluginContext) =>
	updateKv<SetupState>(ctx, SETUP_KEY, EMPTY, (state) => ({ ...state, finishedAt: now() }));

export const exitSetup = (ctx: PluginContext) =>
	updateKv<SetupState>(ctx, SETUP_KEY, EMPTY, (state) => ({ ...state, exitedAt: now() }));

export async function setupSteps(ctx: PluginContext, state: SetupState): Promise<Step[]> {
	const [s, profile, competitors, tracked] = await Promise.all([
		loadSettings(ctx),
		getProfile(ctx),
		listCompetitors(ctx),
		store(ctx).tracked.query({ where: { tracking: true }, limit: 1 }),
	]);
	const passed = new Set(state.passed);
	const done: Record<StepId, boolean> = {
		connect: hasDataForSeo(s) && Boolean(s.llmApiKey),
		google: gscEnabled(s),
		analyze: Boolean(profile),
		review: Boolean(profile?.reviewedAt),
		// Several can be picked, so these count only once the user continues.
		competitors: competitors.length > 0 && passed.has("competitors"),
		track: tracked.items.length > 0 && passed.has("track"),
	};
	return STEPS.map((step) => ({ ...step, done: done[step.id], skipped: !done[step.id] && step.optional && passed.has(step.id) }));
}
