/** Block Kit helpers for the editor panel. */
import type { Block } from "@emdash-cms/blocks/server";

export const context = (text: string): Block => ({ type: "context", text });

export const banner = (title: string, description?: string, variant: "default" | "alert" | "error" = "default"): Block => ({
	type: "banner",
	title,
	...(description ? { description } : {}),
	variant,
});

/** Block Kit limits strings and arrays; keep cells short. */
export const clip = (text: string, length = 200) => (text.length > length ? `${text.slice(0, length - 1)}…` : text);
