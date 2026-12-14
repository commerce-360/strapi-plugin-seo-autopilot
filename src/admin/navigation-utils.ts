import { useLayoutEffect, useState, type RefObject } from "react";

export function useAdminHeaderMenu(anchor: RefObject<HTMLElement | null>) {
	const [target, setTarget] = useState<HTMLDivElement | null>(null);

	useLayoutEffect(() => {
		// EmDash renders the shell header beside the main element that owns plugin pages.
		const shell = anchor.current?.closest("main")?.parentElement;
		const header = shell?.querySelector(":scope > header.sticky");
		const breadcrumbs = header?.querySelector(":scope > div.flex-1");
		if (!breadcrumbs) return;

		const slot = breadcrumbs.ownerDocument.createElement("div");
		slot.className = "seo-header-nav";
		breadcrumbs.before(slot);
		setTarget(slot);
		return () => slot.remove();
	}, [anchor]);

	return target;
}
