import { Badge, Banner, Button, Input, Loader, Select } from "@cloudflare/kumo";
import { CaretRightIcon, ChartLineUpIcon, EnvelopeSimpleIcon, GoogleLogoIcon, WarningIcon, WrenchIcon, type Icon } from "@phosphor-icons/react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { Views } from "../../views";
import { canReuseTextKey, IMAGE_PROVIDERS, imageEndpoint, imageProvider } from "../../lib/image-providers";
import { useView, type Run } from "../api";
import { JSON_MODES, PROVIDERS, type Provider } from "../../lib/providers";
import type { Check } from "../../services/setup-check";
import type { TaskName } from "../../services/schedules";
import { formatNumbersRun, NUMBER_FREQUENCIES, NUMBER_HOURS, NUMBER_WEEKDAYS, numbersFrequency, numbersLabel } from "../../services/numbers-schedule-utils";
import { number } from "../../lib/format";
import { Pill } from "../kit";
import { WebsiteProfile } from "../profile";
import { Bar, Card, DataTable, Note, PageShortcut } from "../ui";
import { API_KEY_HELP, HELP, HELP_STYLES, Item, SECRETS_NOTE } from "./help";
import { SettingsIntegration, SETTINGS_INTEGRATION_STYLES } from "./settings-integration";
import { SETTINGS_NAV_STYLES } from "./settings-nav";

type Data = Views["settings"];
type Values = Record<string, string>;

export function Settings() {
	const { data, error, busy, run } = useView("settings");
	const { active, open } = useSection();
	const [editing, setEditing] = useState(false);
	const ready = data && readiness(data);
	// The Website tab shows summary cards; its form opens in place of the first card.
	const shown = active === "Website" && !editing ? "none" : active;
	const go = (tab: PageTitle) => {
		setEditing(false);
		open(tab);
	};
	return (
		<div className="seo-page">
			<style>{LAYOUT + SETTINGS_NAV_STYLES + SETTINGS_INTEGRATION_STYLES + HELP_STYLES}</style>
			<Bar />
			<div className="seo-settings-body">
				{ready && (
					<nav className="seo-tabs" aria-label="Settings sections">
						{TABS.map((tab) => (
							<TabItem
								key={tab}
								title={tab}
								ready={SECTIONS.filter((section) => TAB_OF[section] === tab).every((section) => ready[section])}
								current={active === tab}
								onClick={() => go(tab)}
							/>
						))}
						<div className="seo-settings-setup mt-auto grid pt-4">
							<PageShortcut page="setup" icon={WrenchIcon}>Run setup again</PageShortcut>
						</div>
					</nav>
				)}
				<div className="seo-scroll seo-settings-scroll">
				<div className="seo-settings-content">
					{error && <Banner variant="error">{error}</Banner>}
				{data?.providerConfigError && <Banner variant="error">The provider configuration for this domain is invalid. Check SEO_AUTOPILOT_PROVIDERS in the CMS runtime.</Banner>}
				{data?.links && Object.keys(data.links).length>0 && <Note>Shared connections · {Object.entries(data.links).map(([name,source])=>name+" from "+source).join(", ")}. Manage overrides in All websites → Integrations.</Note>}
					{!!data?.managed?.length && <Note>Managed by the CMS for this website · {data.managed.join(", ")}</Note>}
					{!data && !error && <Loader aria-label="Loading" />}
					{data && ready && (
						<>
							<div className="sa-stack">
								<Sections data={data} ready={ready} busy={busy} run={run} active={shown} />
								{active === "Website" && (
									<>
										{!editing && <WebsiteCard data={data} busy={busy} run={run} onEdit={() => setEditing(true)} />}
										<IntegrationsCard data={data} onOpen={() => go("Integrations")} />
										<WeeklyReport data={data} run={run} busy={busy} />
										<TrackingCard data={data} onOpen={() => go("Tracking")} onSite={() => setEditing(true)} />
										<AiCard data={data} onOpen={() => go("AI Settings")} />
										<WebsiteProfile />
									</>
								)}
								{/* Hidden, not removed, so check results survive a visit to another tab. */}
								<div hidden={active !== "Website"}>
									<Panel title="Setup check" note="Tests every saved connection.">
										<SetupCheck busy={busy} run={run} />
									</Panel>
								</div>
								{/* Mounted only while shown: the rows are requested on each visit. */}
								{active === "Website" && (
									<Panel title="Activity log" note="What the background jobs did last.">
										<ActivityLog />
									</Panel>
								)}
							</div>
							<Note>{SECRETS_NOTE}</Note>
						</>
					)}
				</div>
				</div>
			</div>
		</div>
	);
}

const COUNTRIES: Record<number, string> = { 2840: "United States", 2826: "United Kingdom", 2704: "Vietnam", 2036: "Australia", 2124: "Canada", 2276: "Germany", 2250: "France", 2392: "Japan", 2356: "India" };

/** One label and value, optionally a link into the tab that edits it. */
function Line({ label, children, onClick }: { label: string; children: ReactNode; onClick?: () => void }) {
	const body = (
		<>
			<span className="sa-muted">{label}</span>
			<span className="seo-line-value">{children}</span>
			{onClick && <CaretRightIcon size={14} />}
		</>
	);
	return onClick ? (
		<button type="button" className="seo-line" onClick={onClick}>{body}</button>
	) : (
		<div className="seo-line">{body}</div>
	);
}

function Card2({ title, note, action, children }: { title: string; note: string; action?: ReactNode; children: ReactNode }) {
	return (
		<section className="sa-card">
			<header>
				<h2>{title}</h2>
				{action}
			</header>
			<span className="sa-muted" style={{ marginTop: -8 }}>{note}</span>
			<div className="seo-lines">{children}</div>
		</section>
	);
}

function WebsiteCard({ data: { values, numbersNextRun }, busy, run, onEdit }: { data: Data; busy: string; run: Run; onEdit: () => void }) {
	return (
		<Card2
			title="Website settings"
			note="Basic information about your website"
			action={
				<div className="flex items-center gap-2">
					<Button size="sm" variant="secondary" loading={busy === "numbers_run:"} disabled={Boolean(busy)} onClick={() => void run("numbers_run")}>Run now</Button>
					<Button size="sm" variant="secondary" onClick={onEdit}>Edit</Button>
				</div>
			}
		>
			<Line label="Website URL">{values.targetDomain ? <a className="text-kumo-link" href={`https://${values.targetDomain}`} target="_blank" rel="noreferrer">https://{values.targetDomain}</a> : "—"}</Line>
			<Line label="Default country">{COUNTRIES[values.locationCode] ?? `Location ${values.locationCode}`}</Line>
			<Line label="Language">{values.languageCode || "—"}</Line>
			<Line label="Default search engine">Google</Line>
			<Line label="Tracked collections">{values.trackedCollections.join(", ") || "—"}</Line>
			<Line label="Brand terms">{values.brandTerms.join(", ") || "—"}</Line>
			<Line label="Collection for AI drafts">{values.draftCollection || "—"}</Line>
			<Line label="Update numbers">{numbersLabel(values.numbersFrequency, values.numbersHour ?? 1, values.numbersWeekday ?? 1)}</Line>
			<Line label="Next run">{formatNumbersRun(numbersNextRun)}</Line>
		</Card2>
	);
}

function WeeklyReport({data,run,busy}:{data: Data;run: Run;busy:string}) {
	if (data.weekly === undefined) return null;
	if (!data.weekly) return <Note>Weekly report unavailable. Reload the workspace to try again.</Note>;
	const {week,text} = data.weekly;
	return <section className="sa-card" id="weekly-report">
		<header><h2>Weekly digest</h2><span className="sa-muted">Week of {week}</span></header>
		<details>
			<summary style={{cursor:"pointer"}}>Read this week’s report</summary>
			<p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",lineHeight:1.65}}>{text}</p>
		</details>
		<div className="flex flex-wrap items-center justify-between gap-3">
			<Note>{data.subscribed ? "Weekly email on · Mondays at 08:00 UTC to your Strapi account." : "Email off · Subscribe to receive this site’s report at your Strapi account email on Mondays at 08:00 UTC."}</Note>
			<Button type="button" variant="secondary" size="sm" disabled={!!busy}
				onClick={()=>void run(data.subscribed ? "unsubscribe_weekly" : "subscribe_weekly")}>
				{data.subscribed ? "Stop weekly email" : "Email me weekly"}
			</Button>
		</div>
	</section>;
}

function IntegrationsCard({ data: { values, saved, weekly, subscribed, manualTreg }, onOpen }: { data: Data; onOpen: () => void }) {
	const google = Boolean(values.ga4PropertyId && saved.gscServiceAccount);
	const gaNote = values.analyticsDate ? "SEO worker · last report " + values.analyticsDate.slice(0,10) : ({
	  "ambiguous":"Several web streams match. Confirm the site measurement ID.",
	  "no-stream":"No matching web stream visible to the reporting account.",
	  "access-required":"Grant the reporting account Viewer access to the GA4 property.",
	  "unavailable":"Analytics report unavailable. Check access and the last worker run."
	} as Record<string,string>)[values.analyticsStatus??""] ?? "Page views and live users";
	const mail = Boolean(values.mailflareUrl && saved.mailflareKey && values.mailflareFrom && values.mailflareMailboxId);
	const digest = Boolean(values.digestTo && (mail || values.digestTransport));
	const rows: [string, string, boolean][] = [
		["Google Search Console", values.reportDate && !saved.gscServiceAccount ? "Search worker · report received " + values.reportDate.slice(0,10) : "Clicks, impressions, index status", Boolean(values.reportDate || (saved.gscServiceAccount && values.gscSiteUrl))],
		["Google Analytics 4", google ? "Page views and live users" : gaNote, google || Boolean(values.analyticsDate)],
		["Treg", manualTreg ? "Manual research · Paid calls require an action in the workspace" : "Keywords, competitors, AI answers", saved.tregToken],
		["PageSpeed / CrUX", values.speedWorkerDate && !saved.pagespeedKey ? "SEO worker · request a mobile check in Audit" : "Core Web Vitals", Boolean(values.speedWorkerDate || saved.pagespeedKey)],
		[weekly ? "Weekly digest (Strapi)" : !mail && values.digestTransport ? "Weekly digest (Strapi)" : "Weekly digest (Mailflare)",
			weekly ? (subscribed ? "In Strapi · Weekly email on" : "In Strapi · Personal email off") : digest && values.digestDay<0 ? "Connected · delivery paused" : "Optional email report",
			Boolean(weekly || digest)],
	];
	return (
		<Card2 title="Integrations" note="Connect your data sources" action={<button type="button" className="sa-link" onClick={onOpen}>Manage all →</button>}>
			{rows.map(([name, note, on]) => (
				<div key={name} className="seo-line">
					<span>
						<strong>{name}</strong>
						<br />
						<span className="sa-muted">{note}</span>
					</span>
					<span className="seo-line-value" style={{ display: "flex", alignItems: "center", gap: 8 }}>
						<Pill tone={on ? "green" : "gray"}>{on ? "Connected" : "Not connected"}</Pill>
						<Button size="sm" variant="secondary" onClick={()=>{
							if (weekly && name.startsWith("Weekly digest")) {
								document.querySelector<HTMLDetailsElement>("#weekly-report details")?.setAttribute("open", "");
								document.getElementById("weekly-report")?.scrollIntoView({block:"center"});
								document.querySelector<HTMLElement>("#weekly-report summary")?.focus();
								return;
							}
							onOpen();
							const section=name==="Treg"?"Treg":name.startsWith("Weekly digest")?"Digest":"Google";
							requestAnimationFrame(()=>document.getElementById("provider-"+section)?.scrollIntoView({block:"start"}));
						}}>{on ? "Manage" : "Connect"}</Button>
					</span>
				</div>
			))}
		</Card2>
	);
}

function TrackingCard({ data: { values }, onOpen, onSite }: { data: Data; onOpen: () => void; onSite: () => void }) {
	return (
		<Card2 title="Tracking settings" note="Choose what to track and how">
			<Line label="Tracked collections" onClick={onSite}>{values.trackedCollections.join(", ") || "—"}</Line>
			<Line label="Target country" onClick={onSite}>{COUNTRIES[values.locationCode] ?? `Location ${values.locationCode}`}</Line>
			<Line label="Search engine">Google</Line>
			<Line label="Keywords per refresh" onClick={onOpen}>{number(values.keywordLimit)}</Line>
			<Line label="Monthly Treg cap" onClick={onOpen}>{values.budgetUsd ? `$${values.budgetUsd}` : "No cap"}</Line>
			<Line label="Monthly AI token cap" onClick={onOpen}>{values.budgetTokens ? number(values.budgetTokens) : "No cap"}</Line>
		</Card2>
	);
}

function AiCard({ data: { values, saved }, onOpen }: { data: Data; onOpen: () => void }) {
	return (
		<Card2 title="AI settings" note="The model behind briefs and analyses" action={<button type="button" className="sa-link" onClick={onOpen}>Manage →</button>}>
			<Line label="Provider">{PROVIDERS[values.llmProvider]?.label ?? values.llmProvider}</Line>
			<Line label="Model">{values.llmModel || PROVIDERS[values.llmProvider]?.model || "—"}</Line>
			<Line label="API key"><Pill tone={saved.llmApiKey ? "green" : "gray"}>{saved.llmApiKey ? "Saved" : "Missing"}</Pill></Line>
		</Card2>
	);
}

const SECTIONS = ["Site", "Treg", "AI Provider", "Image generation", "Google", "Budget", "Digest"] as const;
type SectionTitle = (typeof SECTIONS)[number];
const TABS = ["Website", "Integrations", "Tracking", "AI Settings"] as const;
type PageTitle = (typeof TABS)[number];

/** Which tab shows each form. */
const TAB_OF: Record<SectionTitle, PageTitle> = {
	Site: "Website",
	Treg: "Integrations",
	Google: "Integrations",
	Digest: "Integrations",
	Budget: "Tracking",
	"AI Provider": "AI Settings",
	"Image generation": "AI Settings",
};

const CARD: Record<SectionTitle, [string, string]> = {
	Site: ["Website settings", "What the plugin watches and where it writes"],
	Treg: ["Treg", "Keyword, competitor and AI answer data"],
	Google: ["Google", "Search Console, GA4 and PageSpeed"],
	Digest: ["Weekly digest", "Additional email delivery through Mailflare"],
	Budget: ["Tracking and limits", "Keyword limits and monthly spend caps"],
	"AI Provider": ["AI provider", "The model that writes briefs and analyses"],
	"Image generation": ["Image generation", "Generate images from placeholders in the draft editor"],
};

const INTEGRATION_ICONS: Partial<Record<SectionTitle, Icon>> = {
	Treg: ChartLineUpIcon,
	Google: GoogleLogoIcon,
	Digest: EnvelopeSimpleIcon,
};

const slug = (title: string) => title.toLowerCase().replaceAll(" ", "-");

/** Settings cards with section navigation on the right. */
const LAYOUT = `
.seo-settings-content { display: flex; flex-direction: column; gap: 16px; }
.seo-settings-body { display: flex; flex: 1; min-height: 0; flex-direction: row-reverse; }
.seo-settings-scroll { min-width: 0; }
.seo-lines { display: flex; flex-direction: column; }
.seo-line { display: flex; align-items: center; gap: 12px; width: 100%; padding: 10px 0; border: 0; border-top: 1px solid var(--color-kumo-line); background: none; font: inherit; font-size: 13px; text-align: start; color: var(--text-color-kumo-default); }
.seo-lines > .seo-line:first-child { border-top: 0; }
button.seo-line { cursor: pointer; }
button.seo-line:hover { background: var(--color-kumo-tint); }
.seo-line > .sa-muted:first-child { flex: 1; }
.seo-line > span:first-child:not(.sa-muted) { flex: 1; min-width: 0; }
.seo-line-value { max-width: 60%; overflow-wrap: anywhere; font-weight: 500; text-align: end; }
`;

/** The shown tab lives in the URL hash, so reload and the browser's back button work. */
function useSection() {
	const read = (): PageTitle => {
		const hash = window.location.hash.slice(1);
		return TABS.find((title) => slug(title) === hash) ?? "Website";
	};
	const [active, setActive] = useState(read);
	useEffect(() => {
		const sync = () => setActive(read());
		window.addEventListener("hashchange", sync);
		window.addEventListener("popstate", sync);
		return () => {
			window.removeEventListener("hashchange", sync);
			window.removeEventListener("popstate", sync);
		};
	}, []);
	const open = (title: PageTitle) => {
		window.location.hash = slug(title);
		setActive(title);
	};
	return { active, open };
}

function TabItem({ title, ready, current, onClick }: { title: string; ready: boolean; current: boolean; onClick: () => void }) {
	return (
		<button type="button" aria-current={current ? "page" : undefined} onClick={onClick}>
			{title}
			{!ready && <WarningIcon size={14} weight="fill" className="text-kumo-warning" aria-label="Missing details" />}
		</button>
	);
}

/** A titled card around content that is not a form. */
function Panel({ title, note, children }: { title: string; note: string; children: ReactNode }) {
	return (
		<section className="sa-card">
			<header>
				<h2>{title}</h2>
			</header>
			<span className="sa-muted">{note}</span>
			{children}
		</section>
	);
}

/** Whether each section has what it needs. */
export function readiness({ values, saved, weekly }: Data): Record<SectionTitle, boolean> {
	const endpoint = imageEndpoint(values.imageProvider, values.imageBaseUrl, values);
	return {
		Site: Boolean(values.targetDomain),
		Treg: saved.tregToken,
		"AI Provider": saved.llmApiKey && Boolean(values.llmBaseUrl && (values.llmModel || PROVIDERS[values.llmProvider]?.model)),
		"Image generation": values.imageProvider === "off" || Boolean(endpoint && values.imageModel &&
			(saved.imageApiKey || (saved.llmApiKey && canReuseTextKey(values.imageProvider, endpoint, values)))),
		Google: Boolean(values.reportDate || values.analyticsDate || values.speedWorkerDate || saved.pagespeedKey || (saved.gscServiceAccount && values.gscSiteUrl)),
		Budget: values.budgetUsd > 0 || values.budgetTokens > 0,
		Digest: !!weekly || Boolean(values.digestTo && (values.digestTransport || (values.mailflareUrl && saved.mailflareKey && values.mailflareFrom && values.mailflareMailboxId))) && values.digestDay >= 0,
	};
}

export function Sections({ data, ready, busy, run, active }: {
	data: Data;
	ready: Record<SectionTitle, boolean>;
	busy: string;
	run: Run;
	active: PageTitle | SectionTitle | "none";
}) {
	const { values, saved } = data;
	const shared = { busy, run, active };
	return (
		<>
			<Section
				{...shared}
				title="Site"
				ready={ready.Site}
				action={
					<Button type="button" loading={busy === "numbers_run:"} disabled={Boolean(busy)} onClick={() => void run("numbers_run")}>
						Run now
					</Button>
				}
				initial={{
					trackedCollections: values.trackedCollections.join(", "),
					brandTerms: values.brandTerms.join(", "),
					locationCode: String(values.locationCode),
					languageCode: values.languageCode,
					draftCollection: values.draftCollection,
					numbersFrequency: numbersFrequency(values.numbersFrequency),
					numbersHour: String(values.numbersHour ?? 1),
					numbersWeekday: String(values.numbersWeekday ?? 1),
				}}
			>
				{(field, set) => (
					<>
						<Item help={HELP.trackedCollections}>
							<Input className="w-full" label="Tracked collections (comma separated)" {...field("trackedCollections")} />
						</Item>
						<Item help={HELP.locationCode}>
							<Input className="w-full" label="Location code (2840 = US)" type="number" min={1} {...field("locationCode")} />
						</Item>
						<Item help={HELP.languageCode}>
							<Input className="w-full" label="Language code" {...field("languageCode")} />
						</Item>
						<Item help={HELP.draftCollection}>
							<Input className="w-full" label="Collection for AI drafts" {...field("draftCollection")} />
						</Item>
						<Item help={HELP.brandTerms}>
							<Input className="w-full" label="Brand and product terms (comma separated)" {...field("brandTerms")} />
						</Item>
						<Item help={HELP.numbersHour}>
							<Select
								label="Update numbers"
								className="w-full"
								value={field("numbersFrequency").value}
								onValueChange={(value) => set("numbersFrequency", String(value))}
								items={NUMBER_FREQUENCIES}
							/>
						</Item>
						{field("numbersFrequency").value === "weekly" && (
							<Select
								label="Day"
								className="w-full"
								value={field("numbersWeekday").value}
								onValueChange={(value) => set("numbersWeekday", String(value))}
								items={NUMBER_WEEKDAYS}
							/>
						)}
						<Select
							label="Time"
							className="w-full"
							value={field("numbersHour").value}
							onValueChange={(value) => set("numbersHour", String(value))}
							items={NUMBER_HOURS}
						/>
						<Note>{`Next run: ${formatNumbersRun(data.numbersNextRun)}`}</Note>
						<Note>
							{values.targetDomain
								? `Domain: ${values.targetDomain} (from your site URL, or the Search Console property)`
								: "No public domain yet. Set the site URL in the CMS settings, or add the Search Console property under Google."}
						</Note>
					</>
				)}
			</Section>
			<Section
				{...shared}
				title="Treg"
				checkable
				ready={ready.Treg}
				initial={{
					tregToken: "",
					backlinks: values.backlinks ? "on" : "off",
				}}
			>
				{(field, set) => (
					<>
						{data.manualTreg && <Note>Scheduled jobs cannot start paid Treg calls. Research you request uses your team’s balance.</Note>}
						<Item help={HELP.tregToken}>
							<Input className="w-full" label="Treg token (agent token or dashboard API key)" {...secret(saved.tregToken)} {...field("tregToken")} />
						</Item>
						<Item help={HELP.backlinks}>
							<Select
								label="Backlinks"
								className="w-full"
								value={field("backlinks").value}
								onValueChange={(value) => set("backlinks", String(value))}
								items={{ off: "Off", on: "On" }}
							/>
						</Item>
					</>
				)}
			</Section>
			<Section
				{...shared}
				title="AI Provider"
				checkable
				ready={ready["AI Provider"]}
				initial={{
					llmProvider: values.llmProvider,
					llmBaseUrl: values.llmProvider === "custom" ? values.llmBaseUrl : "",
					llmJsonMode: values.llmJsonMode,
					llmApiKey: "",
					llmModel: values.llmModel,
					writerModel: values.writerModel,
				}}
			>
				{(field, set) => {
					const provider = field("llmProvider").value as Provider;
					const preset = PROVIDERS[provider];
					const custom = provider === "custom";
					// Model names and keys belong to one provider.
					const choose = (next: string) => {
						set("llmProvider", next);
						const same = next === values.llmProvider;
						set("llmModel", same ? values.llmModel : "");
						set("writerModel", same ? values.writerModel : "");
					};
					return (
						<>
							<Item help={HELP.llmProvider}>
								<Select
									label="Provider"
									className="w-full"
									value={provider}
									onValueChange={(value) => choose(String(value))}
									items={Object.fromEntries(Object.entries(PROVIDERS).map(([id, p]) => [id, p.label]))}
								/>
							</Item>
							<Item help={API_KEY_HELP[provider]}>
								<Input className="w-full" label="API key" {...secret(saved.llmApiKey && provider === values.llmProvider)} {...field("llmApiKey")} />
							</Item>
							{custom ? (
								<Item help={HELP.llmBaseUrl}>
									<Input className="w-full" label="Endpoint URL (up to /v1)" placeholder="https://api.example.com/v1" {...field("llmBaseUrl")} />
								</Item>
							) : (
								<Item help={HELP.llmBaseUrl}>
									<Input className="w-full" label="Endpoint URL" value={preset.baseUrl} disabled readOnly />
								</Item>
							)}
							{(custom || provider === "openrouter") && (
								<Item help={HELP.llmJsonMode}>
									<Select
										label="Structured output"
										className="w-full"
										value={field("llmJsonMode").value}
										onValueChange={(value) => set("llmJsonMode", String(value))}
										items={JSON_MODES}
									/>
								</Item>
							)}
							<Item help={HELP.llmModel}>
								<Input
									className="w-full"
									label={custom ? "Model for briefs and analysis" : "Model for briefs and analysis (empty = default)"}
									placeholder={preset.model}
									{...field("llmModel")}
								/>
							</Item>
							<Item help={HELP.writerModel}>
								<Input
									className="w-full"
									label="Model for section writing (empty = default)"
									placeholder={preset.writerModel === preset.model ? "Same as above" : preset.writerModel}
									{...field("writerModel")}
								/>
							</Item>
						</>
					);
				}}
			</Section>
			<Section
				{...shared}
				title="Image generation"
				ready={ready["Image generation"]}
				saveAction="save_image_generation"
				initial={{
					imageProvider: values.imageProvider,
					imageBaseUrl: values.imageBaseUrl,
					imageModel: values.imageModel,
					imageApiKey: "",
				}}
			>
				{(field, set) => {
					const provider = imageProvider(field("imageProvider").value);
					const endpoint = imageEndpoint(provider, field("imageBaseUrl").value, values);
					const reuse = saved.llmApiKey && canReuseTextKey(provider, endpoint, values);
					const same = provider === values.imageProvider && endpoint === imageEndpoint(values.imageProvider, values.imageBaseUrl, values);
					return (
						<>
							<Select label="Image provider" className="w-full" items={IMAGE_PROVIDERS} value={provider} onValueChange={(value) => {
								const next = String(value);
								set("imageProvider", next);
								set("imageModel", next === values.imageProvider ? values.imageModel : "");
								set("imageApiKey", "");
							}} />
							{provider !== "off" && <>
								{provider === "custom" && <Input className="w-full" label="Image API base URL" placeholder={values.llmProvider === "custom" ? values.llmBaseUrl : "https://api.example.com/v1"} {...field("imageBaseUrl")} />}
								<Input className="w-full" label="Image model name" required {...field("imageModel")} />
								<Input className="w-full" label={reuse || (same && saved.imageApiKey) ? "Image API key (optional)" : "Image API key"}
									{...secret(same && saved.imageApiKey)} {...field("imageApiKey")} />
								{reuse && <Note>Uses your text API key if no separate image key is saved.</Note>}
							</>}
						</>
					);
				}}
			</Section>
			<Section
				{...shared}
				title="Google"
				checkable
				note="Search Console, GA4 and PageSpeed"
				ready={ready.Google}
				initial={{ gscServiceAccount: "", gscSiteUrl: values.gscSiteUrl, ga4PropertyId: values.ga4PropertyId, pagespeedKey: "" }}
			>
				{(field) => (
					<>
						{values.analyticsDate && !(values.ga4PropertyId && saved.gscServiceAccount) && <Note>Page views and organic landing pages sync through the SEO worker. Live user counts require direct GA4 access.</Note>}
						{values.speedWorkerDate && !saved.pagespeedKey && <Note>The SEO worker handles speed checks requested in Audit. Its key stays with the worker.</Note>}
						{values.reportDate && !saved.gscServiceAccount && <Note>Google reports and sampled inspections already sync through the search worker. A service account enables direct Google API requests and daily charts.</Note>}
						<Item help={HELP.gscServiceAccount}>
							<Input className="w-full" label="Service account JSON" {...secret(saved.gscServiceAccount)} {...field("gscServiceAccount")} />
						</Item>
						<Item help={HELP.gscSiteUrl}>
							<Input className="w-full" label="Search Console property" placeholder="sc-domain:example.com" {...field("gscSiteUrl")} />
						</Item>
						<Item help={HELP.ga4PropertyId}>
							<Input className="w-full" label="GA4 property ID (optional)" placeholder="123456789" {...field("ga4PropertyId")} />
						</Item>
						<Item help={HELP.pagespeedKey}>
							<Input className="w-full" label="PageSpeed / CrUX API key (optional)" {...secret(saved.pagespeedKey)} {...field("pagespeedKey")} />
						</Item>
					</>
				)}
			</Section>
			<Section
				{...shared}
				title="Budget"
				note={`Used this month: $${(data.spend.microUsd / 1_000_000).toFixed(2)}, ${number(data.spend.tokens)} tokens`}
				ready={ready.Budget}
				initial={{
					budgetUsd: String(values.budgetUsd),
					budgetTokens: String(values.budgetTokens),
					keywordLimit: String(values.keywordLimit),
				}}
			>
				{(field) => (
					<>
						<Item help={HELP.budgetUsd}>
							<Input className="w-full" label="Monthly Treg cap in USD (0 = none)" type="number" min={0} step="0.5" {...field("budgetUsd")} />
						</Item>
						<Item help={HELP.keywordLimit}>
							<Input className="w-full" label="Ranked keywords per refresh (up to 1000)" type="number" min={1} max={1000} {...field("keywordLimit")} />
						</Item>
						<Item help={HELP.budgetTokens}>
							<Input className="w-full" label="Monthly LLM token cap (0 = none)" type="number" min={0} step={1000} {...field("budgetTokens")} />
						</Item>
					</>
				)}
			</Section>
			<Section
				{...shared}
				title="Digest"
				note="Optional weekly email"
				action={
					<Button
						type="button"
						loading={busy === "digest_send:"}
						disabled={Boolean(busy) || !values.digestTo}
						onClick={() => void run("digest_send")}
					>
						Send digest now
					</Button>
				}
				ready={ready.Digest}
				initial={{
					digestTo: values.digestTo,
					digestDay: String(values.digestDay),
					mailflareUrl: values.mailflareUrl,
					mailflareKey: "",
					mailflareFrom: values.mailflareFrom,
					mailflareMailboxId: values.mailflareMailboxId,
				}}
			>
				{(field, set) => (
					<>
						{data.weekly && <Note>Personal weekly subscriptions are in Website → Weekly digest. Use Mailflare below only for separate delivery.</Note>}
						<Item help={HELP.digestTo}>
							<Input className="w-full" label="Recipient" type="email" {...field("digestTo")} />
						</Item>
						<Item help={HELP.digestDay}>
							<Select
								label="Send on (08:00 UTC)"
								className="w-full"
								value={field("digestDay").value}
								onValueChange={(value) => set("digestDay", String(value))}
								items={DAYS}
							/>
						</Item>
						<Item help={HELP.mailflareUrl}>
							<Input className="w-full" label="Mailflare URL" placeholder="https://team.cowork.inc" {...field("mailflareUrl")} />
						</Item>
						<Item help={HELP.mailflareKey}>
							<Input className="w-full" label="Mailflare API key" {...secret(saved.mailflareKey)} {...field("mailflareKey")} />
						</Item>
						<Item help={HELP.mailflareFrom}>
							<Input className="w-full" label="Mailflare sender address" {...field("mailflareFrom")} />
						</Item>
						<Item help={HELP.mailflareMailboxId}>
							<Input className="w-full" label="Mailflare mailbox ID" {...field("mailflareMailboxId")} />
						</Item>
					</>
				)}
			</Section>
		</>
	);
}

const DAYS = { "-1": "Off", "1": "Monday", "2": "Tuesday", "3": "Wednesday", "4": "Thursday", "5": "Friday", "6": "Saturday", "0": "Sunday" };

function SetupCheck({ busy, run }: { busy: string; run: Run }) {
	const [checks, setChecks] = useState<Check[]>([]);
	const check = async () => setChecks((await run("check_setup"))?.checks ?? []);
	return (
		<Card>
			<div className="flex flex-wrap gap-2">
				<Button variant="primary" loading={busy === "check_setup:"} disabled={Boolean(busy)} onClick={() => void check()}>
					Check each API
				</Button>
			</div>
			<CheckResults checks={checks} />
		</Card>
	);
}

const SERVICES: Record<TaskName, string> = {
	jobs: "Writer jobs",
	queue: "Content queue",
	queueResearch: "Writing queue research",
	publish: "Auto-publish",
	outcomes: "Post results",
	ranks: "Rank check",
	audit: "On-page check",
	sync: "Search Console",
	ga4: "GA4",
	digest: "Digest",
	inspect: "Index inspection",
	speed: "Speed",
	crawl: "Site crawl",
	keywords: "Keyword refresh",
	prompts: "AI answers",
	backlinks: "Backlinks",
};

function ActivityLog() {
	return (
		<Card>
			<ActivityRows />
			<Note>Latest run of each task and section failures from the last saved backlink refresh.</Note>
		</Card>
	);
}

function ActivityRows() {
	const { data, error } = useView("activity");
	if (error) return <p className="text-sm text-kumo-danger">{error}</p>;
	if (!data) return <Loader aria-label="Loading" />;
	const rows = [
		...(Object.keys(data.tasks) as TaskName[]).map((name) => ({ key: name, service: SERVICES[name] ?? name, ...data.tasks[name]! })),
		...data.backlinkFailures.map(({ id, at, section, message }) => ({ key: `backlinks:${id}`, service: `Backlinks · ${section}`, at, message, ok: false })),
	].sort((a, b) => b.at.localeCompare(a.at));
	return (
		<DataTable
			empty="Nothing has run yet."
			columns={["Time (UTC)", "Service", "Log"]}
			rows={rows.map((row) => ({
				key: row.key,
				cells: [
					<span className="whitespace-nowrap">{row.at.slice(0, 16).replace("T", " ")}</span>,
					row.service,
					<span className={row.ok ? undefined : "text-kumo-danger"}>{row.message}</span>,
				],
			}))}
		/>
	);
}

function CheckResults({ checks }: { checks: Check[] }) {
	if (!checks.length) return null;
	return (
		<DataTable
			empty=""
			columns={["Service", "Result", "Details"]}
			rows={checks.map((c) => ({
				key: c.name,
				cells: [c.name, <Badge variant={c.state === "ok" ? "success" : c.state === "failed" ? "error" : "secondary"}>{c.state}</Badge>, c.message],
			}))}
		/>
	);
}

const secret = (stored: boolean) => ({
	type: "password",
	autoComplete: "new-password",
	placeholder: stored ? "Saved. Leave empty to keep." : "",
});

interface Field {
	value: string;
	onChange: (event: { target: { value: string } }) => void;
}

/**
 * One section's form; saving only writes the fields it contains. Stays mounted while another page
 * is shown, so unsaved edits survive.
 */
function Section({ title, note, ready, initial, checkable, action, busy, run, active, children, saveAction = "save_settings" }: {
	title: SectionTitle;
	note?: string;
	ready: boolean;
	initial: Values;
	/** Shows a button that tests the saved credentials. */
	checkable?: boolean;
	/** Extra button next to Save. */
	action?: ReactNode;
	busy: string;
	run: Run;
	/** The page being shown. */
	active: PageTitle | SectionTitle | "none";
	saveAction?: string;
	children: (field: (name: string) => Field, set: (name: string, value: string) => void) => ReactNode;
}) {
	const [edits, setEdits] = useState<Values>({});
	const [saving, setSaving] = useState(false);
	const [checks, setChecks] = useState<Check[]>([]);
	// Secret fields start empty, so only a typed value counts as unsaved.
	const unsaved = Object.entries(edits).some(([name, value]) => value !== (initial[name] ?? ""));
	const check = async () => setChecks((await run("check_setup", { value: title }))?.checks ?? []);
	const set = (name: string, value: string) => setEdits((current) => ({ ...current, [name]: value }));
	const field = (name: string): Field => ({
		value: edits[name] ?? initial[name] ?? "",
		onChange: (event) => set(name, event.target.value),
	});
	const submit = async (event: FormEvent) => {
		event.preventDefault();
		setSaving(true);
		setChecks([]);
		const result = await run(saveAction, { values: { ...initial, ...edits } });
		if (result && result.type !== "error") setEdits({});
		setSaving(false);
	};
	if (active !== title && active !== TAB_OF[title]) return null;
	const icon = active === "Integrations" ? INTEGRATION_ICONS[title] : undefined;
	const [name, description] = CARD[title];
	const form = (
		<form id={"provider-"+title} className={icon ? "seo-integration-form" : "sa-card"} style={{ gap: 20 }} onSubmit={(e) => void submit(e)}>
			{!icon && (
				<>
					<header>
						<h2>{name}</h2>
					</header>
					<span className="sa-muted" style={{ marginTop: -8 }}>{description}</span>
				</>
			)}
			{children(field, set)}
			<CheckResults checks={checks} />
			<div className="flex flex-wrap items-center justify-end gap-3">
				<div className="me-auto">
					{!ready && <Note>Missing details.</Note>}
					{checkable && unsaved && <Note>Save before checking.</Note>}
				</div>
				{action}
				{checkable && (
					<Button
						type="button"
						loading={busy === `check_setup:${title}`}
						disabled={Boolean(busy) || unsaved}
						onClick={() => void check()}
					>
						Check connection
					</Button>
				)}
				<Button type="submit" variant="primary" loading={saving} disabled={Boolean(busy)}>
					Save {title}
				</Button>
			</div>
			{note && <Note>{note}</Note>}
		</form>
	);
	if (!icon) return form;
	const status = ready ? "configured" : "missing";
	return (
		<SettingsIntegration name={name} description={description} icon={icon} requiredStatus={status}>
			{form}
		</SettingsIntegration>
	);
}
