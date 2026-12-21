import { ToastProvider } from "@cloudflare/kumo";
import { useEffect, useState } from "react";
import { useAuth, useRBAC } from "@strapi/strapi/admin";
import { useLocation, useNavigate } from "react-router-dom";
import { pages } from "../../src/admin";
import { bind, pageHref, permissions, request, siteHref, type Site } from "./client";
import { Inventory } from "./inventory";
import { Portfolio } from "./portfolio";
import css from "./style.css";

const domain = (site: Site) => new URL(site.origin).host;
function resolvePage(name: string, site: Site) {
	if (name === "inventory") return name;
	if (site.auditOnly) return "audit";
	return Object.hasOwn(pages, "/" + name) ? name : site.network ? "dashboard" : "audit";
}
export default function Workspace() {
	const { allowedActions, isLoading } = useRBAC(permissions);
	const user = useAuth("SEO Autopilot", (state) => state.user?.id);
	if (isLoading) return <p role="status">Opening SEO Autopilot…</p>;
	return (
		<Directory
			key={String(user) + String(allowedActions.canManage)}
			manage={!!allowedActions.canManage}
			memory={"seo-autopilot:last:" + user}
		/>
	);
}

function Directory({ manage, memory }: { manage: boolean; memory: string }) {
	const [sites, set] = useState<Site[]>();
	const [failed, setFailed] = useState(false);
	const location = useLocation();
	const navigate = useNavigate();
	useEffect(() => {
		let live = true;
		request<Site[]>(manage ? "sites" : "directory")
			.then((items) => {
				if (live) set(items);
			})
			.catch(() => {
				if (live) setFailed(true);
			});
		return () => {
			live = false;
		};
	}, [manage]);
	const page = location.pathname.split("/").filter(Boolean).at(-1) || "";
	const selected = new URLSearchParams(location.search).get("site");

	const stored = () => {
		try {
			return localStorage.getItem(memory);
		} catch {
			return null;
		}
	};
	const last = sites?.find((s) => s.id === stored());
	const selectedSite = sites?.find((s) => s.id === selected || domain(s) === selected);
	const site = selected ? selectedSite : page === "seo-autopilot" || page === "portfolio" ? undefined : last;
	function resume() {
		if (!last || !manage) return "portfolio";
		try {
			const section = localStorage.getItem(memory + ":page") || "dashboard";
			if (section.startsWith("settings#") && /^settings#[a-z-]+$/.test(section)) return section;
			return resolvePage(section, last);
		} catch {
			return "dashboard";
		}
	}
	useEffect(() => {
		if (site)
			try {
				localStorage.setItem(memory, site.id);
				const remember = () => {
					const current = resolvePage(page === "writer-job" ? "writer" : page, site);
					try {
						localStorage.setItem(memory + ":page", current + (current === "settings" ? window.location.hash : ""));
					} catch {}
				};
				remember();
				window.addEventListener("hashchange", remember);
				return () => window.removeEventListener("hashchange", remember);
			} catch {
				/* Private browsing. */
			}
	}, [site, memory, page]);
	if (!sites?.length)
		return (
			<section style={{ padding: 32, fontSize: 16, lineHeight: 1.6 }}>
				<h1>SEO Autopilot</h1>
				<p>
					{failed
						? "Could not open SEO Autopilot. Check your permissions."
						: sites
							? "No published websites are assigned to your account."
							: "Opening portfolio…"}
				</p>
			</section>
		);
	if (selected && !site)
		return (
			<section style={{ padding: 32 }}>
				This website is unavailable. <a href={siteHref("portfolio")}>All websites</a>
			</section>
		);
	if (site) bind(site, navigate);
	const screen = site ? resolvePage(page, site) : "portfolio";
	const Screen = pages[("/" + screen) as keyof typeof pages];
	const portfolio = !site || !manage;
	return (
		<div className="sap-root" key={site?.id ?? "all"}>
			<style>{css}</style>
			<div className="sap-frame">
				<header className="sap-strip">
					<a className="sap-home" href={siteHref("portfolio")}>
						SEO Autopilot
					</a>
					<select
						aria-label="Website"
						value={site?.id ?? ""}
						onChange={(e) => {
							const next = sites.find((s) => s.id === e.target.value);
							// Keep the section while dropping site-specific job and entry IDs.
							const nextPage =
								next && manage ? resolvePage(page === "writer-job" ? "writer" : page, next) : "portfolio";
							const hash = nextPage === "settings" && page === "settings" ? location.hash : "";
							window.location.assign(siteHref(nextPage, next?.id) + hash);
						}}
					>
						<option value="">All websites</option>
						{sites.map((s) => (
							<option key={s.id} value={s.id}>
								{domain(s)}
							</option>
						))}
					</select>
					<small>
						{!manage
							? "Assigned websites · Read only"
							: site
								? site.cron
									? "Schedules on"
									: "Manual runs"
								: sites.length + " websites"}
					</small>
					{site && <a href={siteHref("portfolio")}>All websites</a>}
					{!site && last && <a href={siteHref(resume(), last.id)}>Resume {domain(last)} →</a>}
					{site && manage && (
						<>
							<a
								href={pageHref(site.network ? "dashboard" : "audit")}
								aria-current={screen !== "inventory" && screen !== "setup" ? "page" : undefined}
							>
								{site.auditOnly ? "Page audit" : "Workspace"}
							</a>
							{!site.auditOnly && (
								<a href={pageHref("setup")} aria-current={screen === "setup" ? "page" : undefined}>
									Setup
								</a>
							)}
							<a href={pageHref("inventory")} aria-current={screen === "inventory" ? "page" : undefined}>
								Index recovery
							</a>
						</>
					)}
				</header>
				<ToastProvider>
					{portfolio ? (
						<Portfolio manage={manage} sites={site ? [site] : sites} />
					) : screen === "inventory" ? (
						<Inventory site={site} />
					) : (
						<Screen key={location.pathname} />
					)}
				</ToastProvider>
			</div>
		</div>
	);
}
export { Workspace as Component };
