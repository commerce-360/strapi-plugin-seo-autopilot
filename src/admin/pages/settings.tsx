import { Badge, Banner, Button, Input, Loader, Select } from "@cloudflare/kumo";
import { CheckIcon, WarningIcon } from "@phosphor-icons/react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { Views } from "../../views";
import { useView, type Run } from "../api";
import { JSON_MODES, PROVIDERS, type Provider } from "../../lib/providers";
import type { Check } from "../../services/setup-check";
import type { TaskName } from "../../services/schedules";
import { number } from "../../lib/format";
import { Bar, Card, DataTable, Note } from "../ui";
import { API_KEY_HELP, HELP } from "./help";

type Data = Views["settings"];
type Values = Record<string, string>;

export function Settings() {
	const { data, error, busy, run } = useView("settings");
	const { active, open } = useSection();
	const ready = data && readiness(data);
	return (
		<div className="seo-page">
			<style>{LAYOUT}</style>
			<Bar />
			<div className="seo-settings-body">
				{ready && (
					<nav className="seo-settings-menu" aria-label="Settings sections">
						{PAGES.map((title) => (
							<MenuItem
								key={title}
								title={title}
								ready={isSection(title) ? ready[title] : undefined}
								current={active === title}
								onClick={() => open(title)}
							/>
						))}
					</nav>
				)}
				<div className="seo-scroll seo-settings-scroll">
					<div className="seo-settings-content">
						{error && <Banner variant="error">{error}</Banner>}
						{!data && !error && <Loader aria-label="Loading" />}
						{data && ready && (
							<>
								<Sections data={data} ready={ready} busy={busy} run={run} active={active} />
								{isSection(active) && <Note>Secrets are encrypted and never shown again. Leave one empty to keep it.</Note>}
								{/* Hidden, not removed, so check results survive a visit to another page. */}
								<div className={active === "Setup check" ? "" : "hidden"}>
									<SetupCheck busy={busy} run={run} />
								</div>
								{/* Mounted only while shown: the rows are requested on each visit. */}
								{active === "Activity log" && <ActivityLog />}
							</>
						)}
					</div>
				</div>
			</div>
		</div>
	);
}

const SECTIONS = ["Site", "DataForSEO", "AI Provider", "Google", "Budget", "Digest"] as const;
type SectionTitle = (typeof SECTIONS)[number];
const PAGES = [...SECTIONS, "Setup check", "Activity log"] as const;
type PageTitle = (typeof PAGES)[number];

const isSection = (title: PageTitle): title is SectionTitle => (SECTIONS as readonly string[]).includes(title);

const slug = (title: string) => title.toLowerCase().replaceAll(" ", "-");

/** The form and the section menu are two columns that scroll on their own; narrow screens stack them. */
const LAYOUT = `
.seo-settings-body { display: flex; flex: 1; min-height: 0; flex-direction: column; }
.seo-settings-menu { display: flex; flex-shrink: 0; gap: 4px; overflow: auto; padding: 8px 24px; border-bottom: 1px solid var(--color-kumo-line); }
.seo-settings-menu > * { flex-shrink: 0; white-space: nowrap; }
.seo-settings-content { display: flex; max-width: 42rem; flex-direction: column; gap: 20px; }
@media (min-width: 768px) {
	.seo-settings-body { flex-direction: row-reverse; }
	.seo-settings-menu { flex-direction: column; width: 240px; padding: 16px; border-bottom: 0; border-inline-start: 1px solid var(--color-kumo-line); }
}
`;

/** The shown page lives in the URL hash, so reload and the browser's back button work. */
function useSection() {
	const read = (): PageTitle => {
		const hash = window.location.hash.slice(1);
		return PAGES.find((title) => slug(title) === hash) ?? "Site";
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
		// A new page starts at its top, not where the last one was scrolled to.
		document.querySelector(".seo-settings-scroll")?.scrollTo({ top: 0 });
	};
	return { active, open };
}

function MenuItem({ title, ready, current, onClick }: {
	title: string;
	/** Undefined for pages that have nothing to set up. */
	ready?: boolean;
	current: boolean;
	onClick: () => void;
}) {
	const Icon = ready ? CheckIcon : WarningIcon;
	return (
		<button
			type="button"
			className={`flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-start text-sm text-kumo-default ${current ? "bg-kumo-tint font-medium" : ""}`}
			aria-current={current ? "page" : undefined}
			onClick={onClick}
		>
			{title}
			{ready !== undefined && (
				<Icon
					size={16}
					weight={ready ? "bold" : "fill"}
					className={`ms-auto ${ready ? "text-kumo-success" : "text-kumo-warning"}`}
					aria-label={ready ? "Set up" : "Missing details"}
				/>
			)}
		</button>
	);
}

/** Whether each section has what it needs. */
export function readiness({ values, saved }: Data): Record<SectionTitle, boolean> {
	return {
		Site: Boolean(values.targetDomain),
		DataForSEO: values.dataforseoVia === "treg" ? saved.tregToken : saved.dataforseoLogin && saved.dataforseoPassword,
		"AI Provider": saved.llmApiKey && Boolean(values.llmBaseUrl && values.llmModel),
		Google: saved.gscServiceAccount && Boolean(values.gscSiteUrl),
		Budget: values.budgetUsd > 0 || values.budgetTokens > 0,
		Digest: Boolean(values.digestTo && values.mailflareUrl) && saved.mailflareKey && values.digestDay >= 0,
	};
}

export function Sections({ data, ready, busy, run, active }: {
	data: Data;
	ready: Record<SectionTitle, boolean>;
	busy: string;
	run: Run;
	active: PageTitle;
}) {
	const { values, saved } = data;
	const shared = { busy, run, active };
	return (
		<>
			<Section
				{...shared}
				title="Site"
				ready={ready.Site}
				initial={{
					trackedCollections: values.trackedCollections.join(", "),
					brandTerms: values.brandTerms.join(", "),
					locationCode: String(values.locationCode),
					languageCode: values.languageCode,
					draftCollection: values.draftCollection,
				}}
			>
				{(field) => (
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
				title="DataForSEO"
				checkable
				ready={ready.DataForSEO}
				initial={{
					dataforseoVia: values.dataforseoVia,
					dataforseoLogin: "",
					dataforseoPassword: "",
					tregToken: "",
					backlinks: values.backlinks ? "on" : "off",
				}}
			>
				{(field, set) => (
					<>
						<Item help={HELP.dataforseoVia}>
							<Select
								label="Connection"
								className="w-full"
								value={field("dataforseoVia").value}
								onValueChange={(value) => set("dataforseoVia", String(value))}
								items={{ direct: "DataForSEO account", treg: "Treg (no DataForSEO account needed)" }}
							/>
						</Item>
						{field("dataforseoVia").value === "treg" ? (
							<Item help={HELP.tregToken}>
								<Input className="w-full" label="Treg token (agent token or dashboard API key)" {...secret(saved.tregToken)} {...field("tregToken")} />
							</Item>
						) : (
							<>
								<Item help={HELP.dataforseoLogin}>
									<Input className="w-full" label="API login" {...secret(saved.dataforseoLogin)} {...field("dataforseoLogin")} />
								</Item>
								<Item help={HELP.dataforseoPassword}>
									<Input className="w-full" label="API password" {...secret(saved.dataforseoPassword)} {...field("dataforseoPassword")} />
								</Item>
							</>
						)}
						<Item help={HELP.backlinks}>
							<Select
								label="Backlinks"
								className="w-full"
								value={field("backlinks").value}
								onValueChange={(value) => set("backlinks", String(value))}
								items={{ off: "Off", on: "On" }}
							/>
						</Item>
						{field("backlinks").value === "on" && field("dataforseoVia").value === "direct" && (
							<Note>With your own DataForSEO account, the Backlinks API needs its own subscription with a monthly minimum.</Note>
						)}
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
				title="Google"
				checkable
				note="Search Console, GA4 and PageSpeed"
				ready={ready.Google}
				initial={{ gscServiceAccount: "", gscSiteUrl: values.gscSiteUrl, ga4PropertyId: values.ga4PropertyId, pagespeedKey: "" }}
			>
				{(field) => (
					<>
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
							<Input className="w-full" label="Monthly DataForSEO cap in USD (0 = none)" type="number" min={0} step="0.5" {...field("budgetUsd")} />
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
							<Input className="w-full" label="Mailflare URL" placeholder="https://team.mailflare.co" {...field("mailflareUrl")} />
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
			<Note>Latest run of each task.</Note>
		</Card>
	);
}

function ActivityRows() {
	const { data, error } = useView("activity");
	if (error) return <p className="text-sm text-kumo-danger">{error}</p>;
	if (!data) return <Loader aria-label="Loading" />;
	const rows = (Object.keys(data.tasks) as TaskName[])
		.map((name) => ({ name, ...data.tasks[name]! }))
		.sort((a, b) => b.at.localeCompare(a.at));
	return (
		<DataTable
			empty="Nothing has run yet."
			columns={["Time (UTC)", "Service", "Log"]}
			rows={rows.map((row) => ({
				key: row.name,
				cells: [
					<span className="whitespace-nowrap">{row.at.slice(0, 16).replace("T", " ")}</span>,
					SERVICES[row.name] ?? row.name,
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

/** One input per line, with its help underneath. */
const Item = ({ help, children }: { help: ReactNode; children: ReactNode }) => (
	<div className="flex w-full flex-col gap-1.5">
		{children}
		{help}
	</div>
);

/**
 * One section's form; saving only writes the fields it contains. Stays mounted while another page
 * is shown, so unsaved edits survive.
 */
function Section({ title, note, ready, initial, checkable, action, busy, run, active, children }: {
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
	active: PageTitle;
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
		await run("save_settings", { values: { ...initial, ...edits } });
		setEdits({});
		setSaving(false);
	};
	if (active !== title) return null;
	return (
		<form className="flex w-full flex-col gap-5" onSubmit={(e) => void submit(e)}>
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
}
