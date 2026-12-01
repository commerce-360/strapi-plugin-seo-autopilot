/** Monthly spend ledger: DataForSEO cost from each response, and LLM tokens. */
import type { PluginContext } from "emdash";
import { ServiceError } from "../lib/http";
import { now, store } from "../lib/store";
import type { Settings, Spend } from "../types";

export class BudgetError extends ServiceError {
	constructor(message: string) {
		super("Budget", message);
		this.name = "BudgetError";
	}
}

const month = () => now().slice(0, 7);

export async function currentSpend(ctx: PluginContext): Promise<Spend> {
	return (await store(ctx).spend.get(month())) ?? { month: month(), microUsd: 0, tokens: 0 };
}

/** Throws when the month's cap for this kind of spend is already used up. */
export async function checkBudget(ctx: PluginContext, s: Settings, kind: "usd" | "tokens"): Promise<void> {
	const cap = kind === "usd" ? s.budgetUsd : s.budgetTokens;
	if (!cap) return;
	const spend = await currentSpend(ctx);
	const used = kind === "usd" ? spend.microUsd / 1_000_000 : spend.tokens;
	if (used < cap) return;
	throw new BudgetError(
		kind === "usd" ? `monthly DataForSEO cap of $${cap} is reached` : `monthly LLM cap of ${cap} tokens is reached`,
	);
}

export async function recordSpend(ctx: PluginContext, add: { usd?: number; tokens?: number }): Promise<void> {
	const microUsd = Math.round((add.usd ?? 0) * 1_000_000) || 0;
	const tokens = Math.round(add.tokens ?? 0) || 0;
	if (!microUsd && !tokens) return;
	const { spend } = store(ctx);
	const id = month();
	// Created only when absent; the increment below is atomic.
	await spend.compareAndSet(id, null, { month: id, microUsd: 0, tokens: 0 });
	await spend.updateIf(id, { where: {}, delta: { microUsd: { inc: microUsd }, tokens: { inc: tokens } } });
}
