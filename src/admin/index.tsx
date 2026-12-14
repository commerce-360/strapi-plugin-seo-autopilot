/** React admin pages by path, including legacy URLs. */
import { Audit } from "./pages/audit";
import { Backlinks } from "./pages/backlinks";
import { Comments } from "./pages/comments";
import { Competitors } from "./pages/competitors";
import { Content } from "./pages/content";
import { ContentAutomation } from "./pages/content-automation";
import { ContentSchedule } from "./pages/content-schedule";
import { Keywords } from "./pages/keywords";
import { KeywordTools } from "./pages/research";
import { Opportunities } from "./pages/opportunities";
import { Overview } from "./pages/overview";
import { Pages } from "./pages/pages";
import { Performance } from "./pages/performance";
import { contentEditorPanels } from "./post-checklist";
import { Settings } from "./pages/settings";
import { Setup } from "./pages/setup";
import { SummaryRedirect } from "./pages/summary";
import { Visibility } from "./pages/visibility";
import { Writer, WriterJob } from "./pages/writer";

export { contentEditorPanels };

export const pages = {
	"/dashboard": Overview,
	"/keywords": Keywords,
	"/pages": Pages,
	"/content": Content,
	"/content-schedule": ContentSchedule,
	"/content-automation": ContentAutomation,
	"/comments": Comments,
	"/settings": Settings,
	"/setup": Setup,
	"/summary": SummaryRedirect,
	"/opportunities": Opportunities,
	"/research": KeywordTools,
	"/competitors": Competitors,
	"/visibility": Visibility,
	"/backlinks": Backlinks,
	"/audit": Audit,
	"/writer": Writer,
	"/writer-job": WriterJob,
	"/queue": Content,
	"/performance": Performance,
};
