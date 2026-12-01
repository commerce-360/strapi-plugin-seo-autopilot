import { defineConfig } from "tsdown";

export default defineConfig({
	entry: { index: "src/index.ts", plugin: "src/plugin.ts", admin: "src/admin/index.tsx" },
	format: "esm",
	dts: false,
	platform: "neutral",
	// Everything from node_modules is provided by the site.
	external: [/^emdash/, /^@emdash-cms\//, /^@cloudflare\/kumo/, /^@phosphor-icons\//, /^echarts/, /^react/],
});
