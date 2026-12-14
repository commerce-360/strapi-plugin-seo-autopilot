import type { PluginContext } from "emdash";
import { errorMessage } from "./http";

export async function readSettingsValues(ctx: PluginContext, knownKeys: readonly string[]): Promise<Map<string, unknown>> {
	try {
		const values = await ctx.settings.list();
		return new Map(values.map(({ key, value }) => [key, value]));
	} catch (error) {
		// Older installations can retain encrypted values for settings removed from the schema.
		if (errorMessage(error) !== "Encrypted plugin setting is not declared as a secret") throw error;
		const values = await Promise.all(knownKeys.map(async (key) => [key, await ctx.settings.get(key)] as const));
		return new Map(values);
	}
}
