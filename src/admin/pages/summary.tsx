import { useEffect } from "react";
import { pageHref } from "../api";
import { PageLink } from "../ui";

/** Keep existing bookmarks after retiring the standalone Site summary. */
export function SummaryRedirect() {
	useEffect(() => {
		window.location.replace(pageHref("dashboard"));
	}, []);
	return <PageLink page="dashboard">Open Overview</PageLink>;
}
