/** React admin pages by path. The bar in ./ui.tsx links to them. */
import { Audit } from "./pages/audit";
import { Backlinks } from "./pages/backlinks";
import { Competitors } from "./pages/competitors";
import { Keywords } from "./pages/keywords";
import { Opportunities } from "./pages/opportunities";
import { Overview } from "./pages/overview";
import { Performance } from "./pages/performance";
import { Queue } from "./pages/queue";
import { Settings } from "./pages/settings";
import { Setup } from "./pages/setup";
import { Visibility } from "./pages/visibility";
import { Writer } from "./pages/writer";

export const pages = {
	"/dashboard": Overview,
	"/setup": Setup,
	"/opportunities": Opportunities,
	"/keywords": Keywords,
	"/competitors": Competitors,
	"/visibility": Visibility,
	"/backlinks": Backlinks,
	"/audit": Audit,
	"/writer": Writer,
	"/queue": Queue,
	"/performance": Performance,
	"/settings": Settings,
};
