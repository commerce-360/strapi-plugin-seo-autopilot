import { ToastProvider } from "@cloudflare/kumo";
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { pages } from "../../src/admin";
import { bind, pageHref, request, type Site } from "./client";
import { Inventory } from "./inventory";
import css from "./style.css";

export default function Workspace() {
	const [sites, set] = useState<Site[]>();
	const [failed, setFailed] = useState(false);
	const navigate = useNavigate();
	const location = useLocation();
	useEffect(() => {
		request<Site[]>("sites")
			.then(set)
			.catch(() => setFailed(true));
	}, []);
	if (!sites?.length)
		return (
			<section style={{ padding: 32, fontSize: 16, lineHeight: 1.6 }}>
				<h1>SEO Autopilot</h1>
				<p>
					{failed
						? "Check your SEO Autopilot permissions."
						: sites
							? "Configure at least one site in config/plugins before running an audit."
							: "Opening workspace…"}
				</p>
			</section>
		);
	const site = sites.find((s) => s.id === new URLSearchParams(location.search).get("site")) ?? sites[0];
	bind(site, navigate);
	const page = location.pathname.split("/").filter(Boolean).at(-1) || "";
	const key = ("/" + page) as keyof typeof pages;
	const Screen = site.auditOnly
		? pages["/audit"]
		: Object.hasOwn(pages, key)
			? pages[key]
			: pages[site.network ? "/dashboard" : "/audit"];
	return (
		<div className="sap-root" key={site.id}>
			<style>{css}</style>
			<div className="sap-frame">
				<header className="sap-strip">
					<strong>SEO Autopilot</strong>
					<select
						aria-label="Website"
						value={site.id}
						onChange={(e) => {
							const target = sites.find((s) => s.id === e.target.value);
							const start = page === "inventory" ? "inventory" : target?.network ? "dashboard" : "audit";
							const url = new URL(pageHref(start), window.location.origin);
							url.searchParams.set("site", e.target.value);
							window.location.assign(url);
						}}
					>
						{sites.map((s) => (
							<option key={s.id} value={s.id}>
								{new URL(s.origin).host}
							</option>
						))}
					</select>
					<small>
						{site.network ? "Connections enabled" : "Local audits only"} ·{" "}
						{site.cron ? "Schedules on" : "Manual runs"}
					</small>
					<a
						href={pageHref(site.network ? "dashboard" : "audit")}
						aria-current={page !== "inventory" && page !== "setup" ? "page" : undefined}
					>
						{site.auditOnly ? "Page audit" : "Workspace"}
					</a>
					{!site.auditOnly && (
						<a href={pageHref("setup")} aria-current={page === "setup" ? "page" : undefined}>
							Setup
						</a>
					)}
					<a href={pageHref("inventory")} aria-current={page === "inventory" ? "page" : undefined}>
						Index recovery
					</a>
				</header>
				<ToastProvider>
					{page === "inventory" ? <Inventory site={site} /> : <Screen key={location.pathname} />}
				</ToastProvider>
			</div>
		</div>
	);
}
export { Workspace as Component };
