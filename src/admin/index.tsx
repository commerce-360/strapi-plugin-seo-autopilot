/** React admin pages by path. The bar in ./ui.tsx links to them. */
import { Health } from "./pages/health";
import { Overview } from "./pages/overview";
import { Performance } from "./pages/performance";
import { Research } from "./pages/research";
import { Settings } from "./pages/settings";
import { Writer } from "./pages/writer";

export const pages = {
	"/dashboard": Overview,
	"/performance": Performance,
	"/research": Research,
	"/writer": Writer,
	"/health": Health,
	"/settings": Settings,
};
