import type { PageRow, Views } from "../../views";
import type { Run } from "../api";

export interface SitePagesProps {
	data: Views["sitePages"];
	busy: string;
	run: Run;
}

export interface PagePerformanceProps extends SitePagesProps {
	onOpen: (page: PageRow) => void;
}
