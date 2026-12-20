import { currentSite, visitHref } from "../../strapi/admin/client";
import { LinkButton, type LinkButtonProps } from "@cloudflare/kumo";
import { CalendarBlankIcon, ChartBarIcon, ChartLineUpIcon, ChatsIcon, FileTextIcon, GearIcon, GlobeIcon, LightbulbIcon, LinkSimpleIcon, MagnifyingGlassIcon, ShieldCheckIcon, SparkleIcon, TrophyIcon } from "@phosphor-icons/react";
import { useEffect, useRef, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { number } from "../lib/format";
import { pageHref, useNav } from "./api";
import { CompareSwitch, PeriodSelect, STYLES } from "./kit";
import type { NavigationTab, PageToolsProps, Subpage } from "./navigation-types";
import { useAdminHeaderMenu } from "./navigation-utils";

const TABS = {
	dashboard: { label: "Overview", Icon: ChartLineUpIcon },
	keywords: { label: "Keywords", Icon: MagnifyingGlassIcon },
	pages: { label: "Pages", Icon: GlobeIcon },
	content: { label: "Content", Icon: FileTextIcon },
	audit: { label: "Audit", Icon: ShieldCheckIcon },
} satisfies Record<string, NavigationTab>;

const SUBPAGES: Record<string, Subpage> = {
	visibility: { parent: "dashboard", label: "AI visibility", Icon: SparkleIcon },
	comments: { parent: "dashboard", label: "Brand mentions", Icon: ChatsIcon },
	research: { parent: "keywords", label: "Keyword research", Icon: MagnifyingGlassIcon },
	competitors: { parent: "keywords", label: "Competitors", Icon: TrophyIcon },
	opportunities: { parent: "keywords", label: "Opportunities", Icon: LightbulbIcon },
	performance: { parent: "pages", label: "Performance", Icon: ChartBarIcon },
	backlinks: { parent: "pages", label: "Backlinks", Icon: LinkSimpleIcon },
	"content-schedule": { parent: "content", label: "Schedule", Icon: CalendarBlankIcon },
};

/** The bar stays in place while the page body scrolls. Only the tab strip scrolls horizontally. */
export const FRAME = `
.seo-page { display: flex; min-width: 0; flex-direction: column; height: 100%; min-height: 0; }
.seo-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 24px; }
.seo-bar { display: flex; min-width: 0; flex-shrink: 0; align-items: center; gap: 16px; padding: 12px clamp(8px, 3vw, 24px); border-bottom: 1px solid var(--color-kumo-line); }
.seo-header-nav { display: flex; flex: 0 1 auto; min-width: 0; align-items: center; }
.seo-main-nav { display: flex; flex: 1 1 auto; min-width: 0; gap: 4px; overflow-x: auto; scrollbar-width: none; }
.seo-main-nav::-webkit-scrollbar { display: none; }
.seo-main-nav a { display: inline-flex; flex-shrink: 0; align-items: center; gap: 6px; height: 32px; font-size: 13px; white-space: nowrap; }
@media (max-width: 767px) {
	.seo-header-nav .seo-main-nav a { padding-inline: 8px; }
	.seo-header-nav .seo-main-nav a span { display: none; }
}
.seo-page-tools { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 12px; }
.seo-page-links { display: flex; min-width: 0; flex-direction: column; gap: 8px; }
.seo-page-section-tools { display: flex; min-width: 0; flex-wrap: wrap; align-items: center; gap: 8px; }
.seo-page-section-tools > :last-child { border-inline-start: 1px solid var(--color-kumo-line); padding-inline-start: 8px; }
.seo-page-shortcuts, .seo-page-buttons { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.seo-page-actions { display: flex; align-items: center; max-width: 100%; min-width: 0; margin-inline-start: auto; margin-block: -2px; padding-block: 2px; overflow-x: auto; }
.seo-page-control { flex-shrink: 0; }
.seo-page-buttons { justify-content: flex-end; }
.seo-page-divider { flex-shrink: 0; height: 1em; margin-inline: 1.2em; border-inline-start: 1px solid var(--color-kumo-line); }
.seo-page-status { max-width: 100%; margin: 0; text-align: end; }
`;

function currentPage() {
	const page = window.location.pathname.split("/").filter(Boolean).at(-1) ?? "";
	if (page === "seo-autopilot") return currentSite().network ? "dashboard" : "audit";
	if (page === "queue") return "content";
	if (page === "content-automation") return "content-schedule";
	return page === "writer-job" ? "writer" : page;
}

/** Changes page without reloading the admin. */
export function visit(event: MouseEvent<HTMLAnchorElement>) {
	if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
	event.preventDefault();
	visitHref(event.currentTarget.href);
}

export function Bar() {
	const page = currentPage();
	const active = page === "writer" ? "content" : SUBPAGES[page]?.parent ?? page;
	const menu = useRef<HTMLElement>(null);
	const anchor = useRef<HTMLStyleElement>(null);
	const target = useAdminHeaderMenu(anchor);

	useEffect(() => {
		const strip = menu.current;
		const tab = strip?.querySelector("[aria-current]");
		if (!strip || !tab) return;

		const revealTab = () => {
			const bounds = strip.getBoundingClientRect();
			const item = tab.getBoundingClientRect();
			if (item.left < bounds.left) strip.scrollLeft += item.left - bounds.left;
			else if (item.right > bounds.right) strip.scrollLeft += item.right - bounds.right;
		};
		revealTab();
		const observer = new ResizeObserver(revealTab);
		observer.observe(strip);
		return () => observer.disconnect();
	}, [active, target]);

	const tabStyle = (selected: boolean) =>
		`rounded-lg px-3 text-sm ${selected ? "bg-kumo-tint font-medium text-kumo-link" : "text-kumo-default"}`;

	if (currentSite().auditOnly) return <style ref={anchor}>{FRAME + STYLES}</style>;

	const nav = (
		<nav ref={menu} className="seo-main-nav" aria-label="SEO Autopilot">
			{Object.entries(TABS).map(([id, { label, Icon }]) => (
				<a key={id} href={pageHref(id)} onClick={visit} className={tabStyle(active === id)}
					aria-current={page === id ? "page" : active === id ? "true" : undefined} aria-label={label} title={label}>
					<Icon size={16} aria-hidden="true" />
					<span>{label}</span>
				</a>
			))}
			<a href={pageHref("settings")} onClick={visit} className={tabStyle(page === "settings")}
				aria-current={page === "settings" ? "page" : undefined} aria-label="Settings" title="Settings">
				<GearIcon size={16} aria-hidden="true" />
				<span>Settings</span>
			</a>
		</nav>
	);

	return (
		<>
			<style ref={anchor}>{FRAME + STYLES}</style>
			{target ? createPortal(nav, target) : <header className="seo-bar">{nav}</header>}
		</>
	);
}

export function PageTools({ links, afterSection, actions, range, subtitle }: PageToolsProps) {
	const page = currentPage();
	const parent = SUBPAGES[page]?.parent ?? page;
	const subpages = Object.entries(SUBPAGES).filter(([, subpage]) => subpage.parent === parent);
	const section = subpages[0]?.[1].parent;
	const sectionLinks = section ? [[section, TABS[section]] as const, ...subpages] : [];
	const sectionMenu = section && (
		<nav className="seo-page-shortcuts" aria-label={`${TABS[section].label} pages`}>
			{sectionLinks.map(([id, { label, Icon }]) => (
				<LinkButton key={id} href={pageHref(id)} onClick={visit} size="sm" icon={Icon}
					variant={id === page ? "primary" : "secondary"} aria-current={id === page ? "page" : undefined}>
					{id === "comments" ? <BrandMentionsLabel label={label} /> : label}
				</LinkButton>
			))}
		</nav>
	);
	const showPeriod = page !== "settings";
	const hasControls = Boolean(range || actions || showPeriod);
	const hasActions = Boolean(subtitle || hasControls);
	const divider = <span className="seo-page-divider" aria-hidden="true" />;
	if (!section && !links && !afterSection && !hasActions) return null;
	return (
		<div className="seo-page-tools">
			{(section || links || afterSection) && (
				<div className="seo-page-links">
					{section && afterSection ? (
						<div className="seo-page-section-tools">{sectionMenu}<div>{afterSection}</div></div>
					) : <>{sectionMenu}{afterSection}</>}
					{links && <nav className="seo-page-shortcuts" aria-label="Related pages">{links}</nav>}
				</div>
			)}
			{hasActions && (
				<div className="seo-page-actions">
					{subtitle && <p className="sa-muted seo-page-status">{subtitle}</p>}
					{subtitle && hasControls && divider}
					{range && <div className="seo-page-control"><CompareSwitch /></div>}
					{range && actions && divider}
					{actions && <div className="seo-page-buttons">{actions}</div>}
					{showPeriod && (range || actions) && divider}
					{showPeriod && (
						<div className="seo-page-control">
							<PeriodSelect />
						</div>
					)}
				</div>
			)}
		</div>
	);
}

export function PageShortcut({ page, children, icon, variant = "secondary" }: {
	page: string;
	children: ReactNode;
	icon?: LinkButtonProps["icon"];
	variant?: LinkButtonProps["variant"];
}) {
	return (
		<LinkButton href={pageHref(page)} onClick={visit} size="sm" variant={variant} icon={icon ?? SUBPAGES[page]?.Icon}>
			{children}
		</LinkButton>
	);
}

function BrandMentionsLabel({ label }: { label: string }) {
	const { unread } = useNav();
	return unread > 0 ? `${label} (${number(unread)} unread)` : label;
}
