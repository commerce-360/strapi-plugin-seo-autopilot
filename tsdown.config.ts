import { defineConfig } from "tsdown";

export default defineConfig({
	entry: { index: "src/index.ts", plugin: "src/plugin.ts", admin: "src/admin/index.tsx" },
	format: "esm",
	dts: false,
	platform: "neutral",
	inputOptions: { resolve: { mainFields: ["module", "main"] } },
	inlineOnly: ["@date-fns/tz", /^@dnd-kit\//],
	// The site provides React and the shared admin packages.
	external: [/^emdash/, /^@emdash-cms\//, /^@cloudflare\/kumo/, /^@phosphor-icons\//, /^echarts/, /^react/],
});
