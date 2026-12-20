import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { readFileSync, mkdirSync, readdirSync, unlinkSync } from "node:fs";

mkdirSync("dist/admin", { recursive: true });
for (const file of readdirSync("dist/admin")) {
	if (/^(panel|workspace|chunk)-[A-Z0-9]+\.mjs$/.test(file)) unlinkSync("dist/admin/" + file);
}
execFileSync(
	process.execPath,
	[
		"node_modules/@tailwindcss/cli/dist/index.mjs",
		"-i",
		"strapi/admin/style.css",
		"-o",
		"dist/admin/theme.css",
		"--minify",
	],
	{ stdio: "inherit" },
);
// Strapi's root size differs from Tailwind's. Contain both the reset and tokens
// to Autopilot while mounted, including the component library's floating panels.
const css = readFileSync("dist/admin/theme.css", "utf8")
	.replaceAll(":root", ":scope")
	.replaceAll(":host", ":scope")
	.replace(/(\d*\.?\d+)rem\b/g, (_, n) => Number(n) * 16 + "px");
unlinkSync("dist/admin/theme.css");
await build({
	entryPoints: ["strapi/server/index.ts"],
	outfile: "dist/server/index.js",
	platform: "node",
	target: "node22",
	format: "cjs",
	bundle: true,
	footer: { js: "module.exports = module.exports.default;" },
});
await build({
	entryPoints: ["strapi/admin/index.tsx"],
	outdir: "dist/admin",
	outExtension: { ".js": ".mjs" },
	platform: "browser",
	format: "esm",
	target: "es2022",
	splitting: true,
	bundle: true,
	minify: true,
	jsx: "automatic",
	external: ["react", "react-dom", "react-router-dom", "@strapi/strapi/admin"],
	define: { "process.env.NODE_ENV": '"production"' },
	plugins: [
		{
			name: "react-interop",
			setup(build) {
				build.onResolve({ filter: /^react$/ }, (args) =>
					args.kind === "require-call" ? { path: "react", namespace: "require-peer" } : undefined,
				);
				build.onLoad({ filter: /.*/, namespace: "require-peer" }, () => ({
					loader: "js",
					contents: 'import * as React from "react"; module.exports = React;',
				}));
			},
		},
		{
			name: "scoped-css",
			setup(build) {
				build.onLoad({ filter: /style\.css$/ }, () => ({
					loader: "text",
					contents: "@scope (.sap-root, [data-base-ui-portal]) {" + css + "}",
				}));
			},
		},
	],
});
