import { currentSite } from "../../../strapi/admin/client";
import { Badge, Button, Meter, Tabs } from "@cloudflare/kumo";
import { GlobeIcon } from "@phosphor-icons/react";
import { useRef, useState } from "react";
import { day, ISSUE_LABELS, number } from "../../lib/format";
import type { HealthLevel } from "../../types";
import type { Views } from "../../views";
import { contentHref, useView, type Run } from "../api";
import { useTableColumns } from "../table-columns";
import { SiteAuditDashboard } from "./site-audit/dashboard";
import { auditDashboardData, formatAuditTime } from "./site-audit/utils";
import { ActionButton, BarButton, Card, Count, DataTable, Hint, Note, Page, PagedTable, PageLink, Stat, TaskNote, TextLink } from "../ui";

const LEVELS: { level: HealthLevel; title: string; note: string; action: string; label: string; task: "audit" | "crawl" | "speed" }[] = [
	{ level: "onpage", title: "On-page", note: "Strapi content and internal links. Runs locally.", action: "onpage_run", label: "Run", task: "audit" },
	{ level: "crawl", title: "Crawl", note: "Treg OnPage checks up to 500 pages. Run again to collect results.", action: "crawl_run", label: "Crawl", task: "crawl" },
	{ level: "speed", title: "Speed", note: "CrUX field data (lab run as fallback), top 20 pages by clicks, weekly. One page per click.", action: "speed_run", label: "Check", task: "speed" },
];

const LINK_TABS = [
	{ value: "most", label: "Most linked pages" },
	{ value: "orphans", label: "Orphan pages" },
	{ value: "generic", label: "Generic link text" },
] as const;
const MOST_LINKED_COLUMNS = ["Page", "Path", "Pages linking to it"];
const ORPHAN_COLUMNS = ["Page", "Path"];
const GENERIC_LINK_COLUMNS = ["Page", "Links", "Action"];

export function Audit() {
	const { data, error, busy, run } = useView("health");
	const audit = data && auditDashboardData(data);
	if (!currentSite().network) {
		return <Page data={data} error={error} afterSection={<h1 className="text-lg font-semibold">On-page audit</h1>}>
			{(ready)=><Content data={ready} busy={busy} run={run} />}
		</Page>;
	}
	const completedAt = audit?.archive.runs.at(-1)?.date ?? audit?.legacy?.updatedAt;
	return (
		<Page
			data={data}
			error={error}
			afterSection={audit && (
				<div className="flex flex-wrap items-center gap-2">
					<h1 className="sr-only">Audit</h1>
					{audit.domain !== null && (
						<span className="sa-muted flex items-center gap-1"><GlobeIcon size={16} aria-hidden="true" />{audit.domain || <PageLink page="settings">Configure site</PageLink>}</span>
					)}
				</div>
			)}
			subtitle={audit && (completedAt ? <Hint text={formatAuditTime(completedAt)}>Crawled {day(completedAt)}</Hint> : "No completed crawl")}
			actions={audit && (
				<>
				<BarButton title="Check up to 12 published URLs in this website" disabled={Boolean(busy)} loading={busy === "published_html:"} onClick={() => void run("published_html")}>Check live pages</BarButton>
				<BarButton title="Start or collect a billed Treg crawl" disabled={Boolean(busy)} loading={busy === "crawl_run:"} onClick={() => void run("crawl_run")}>
					Crawl with Treg
				</BarButton></>
			)}
		>
			{(data) => (
				<>
					{data.summaries.crawl?.note && <Note>{data.summaries.crawl.note}</Note>}
					<SiteAuditDashboard data={data} />
					<details className="sa-audit-tools" open>
						<summary className="cursor-pointer text-sm font-medium text-kumo-default">On-page, crawl, speed, and internal-link tools</summary>
						<div className="mt-4 flex flex-col gap-6">
							<Content data={data} busy={busy} run={run} />
						</div>
					</details>
				</>
			)}
		</Page>
	);
}

function Content({ data, busy, run }: { data: Views["health"]; busy: string; run: Run }) {
	const [level, setLevel] = useState<HealthLevel>("onpage");
	const [type, setType] = useState("");
	const issueHeading = useRef<HTMLHeadingElement>(null);
	const summary = data.summaries[level];
	const current = LEVELS.find((l) => l.level === level)!;
	const issues = data.issues.filter((i) => i.data.level === level);
	const shown = issues.filter((i) => !type || i.data.type === type).slice(0, 100);
	const counts = Object.entries(summary?.counts ?? {}).sort((a, b) => b[1] - a[1]);
	return (
		<>
			<div className={currentSite().network ? "grid grid-cols-1 gap-4 md:grid-cols-3" : "grid grid-cols-1"}>
				{LEVELS.filter(item=>currentSite().network || item.level==="onpage").map((item) => {
					const result = data.summaries[item.level];
					return (
						<Card key={item.level} title={item.title}>
							{result ? (
								<Meter label={`${result.pages} page(s), ${day(result.updatedAt)}`} value={result.score} max={100} customValue={`${result.score} / 100`} />
							) : (
								<Note>Not run yet.</Note>
							)}
							<Note>{item.level==="speed" && data.speedWorker ? "One mobile check per request. Results appear after the SEO worker runs." : item.note}</Note>
							{item.level==="speed" && data.speedWorker && result?.note && <Note>{result.note}</Note>}
							{item.level==="speed" && data.speedFailed && <Note>The last mobile check failed. Previous results are kept.</Note>}
							<div className="flex flex-wrap gap-2">
								<ActionButton id={item.action} busy={busy} run={run} primary size="sm">{item.level==="speed" && data.speedWorker ? "Request check" : item.label}</ActionButton>
								{currentSite().network && <Button size="sm" variant={level === item.level ? "primary" : "secondary"} onClick={() => { setLevel(item.level); setType(""); }}>
									Show issues
								</Button>}
							</div>
						</Card>
					);
				})}
			</div>
			<TaskNote label={`${current.title} task`} status={data.tasks[current.task]} />
			{summary?.note && <Note>{summary.note}</Note>}
			<InternalLinks data={data} />
			{currentSite().network && <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
				<Stat label="Indexed posts" value={data.inspected.indexed} />
				<Stat label="Not indexed" value={data.inspected.notIndexed} note="Details on Performance" />
				<Stat label="Not inspected yet" value={data.inspected.pending} />
				<div className="flex flex-wrap items-center gap-2 md:col-span-3">
					{data.inspectionSource === "unconfigured" ? (
						<PageLink page="settings">Connect Google Search Console</PageLink>
					) : (
						<>
							<ActionButton id="inspect_batch" busy={busy} run={run} size="sm">
								{data.inspectionSource === "worker" ? "Reload inspections" : "Inspect next batch"}
							</ActionButton>
							<Note>
								{data.inspectionSource === "worker"
									? "Uses the latest stored results. The search worker schedules fresh inspections."
									: "Checks up to five eligible URLs in Search Console, within the daily quota."}
							</Note>
						</>
					)}
				</div>
			</div>}
			<Card title={`${current.title} issues by type`}>
				<DataTable
					empty={summary ? "No issues found." : "Run this check first."}
					columns={["Issue", "Count"]}
					rows={counts.map(([key, count]) => ({
						key,
						cells: [
							<Button
								type="button"
								variant="ghost"
								className="h-auto p-0 text-kumo-link underline hover:bg-transparent"
								aria-pressed={type === key}
								onClick={() => {
									setType(key);
									requestAnimationFrame(() => {
										issueHeading.current?.focus({ preventScroll: true });
										issueHeading.current?.scrollIntoView({ block: "start" });
									});
								}}
							>
								{ISSUE_LABELS[key] ?? key}
							</Button>,
							<Count value={count} />,
						],
					}))}
				/>
			</Card>
			<Card>
				<h2 ref={issueHeading} tabIndex={-1} className="scroll-mt-4 text-base font-medium text-kumo-default">{type ? (ISSUE_LABELS[type] ?? type) : "All issues"}</h2>
				<DataTable
					empty="Nothing to fix."
					columns={["Page", "Issue", "Detail", "First seen", "Action"]}
					rows={shown.map(({ id, data: issue }) => ({
						key: id,
						cells: [
							issue.title,
							<Badge variant={issue.severity === "error" ? "error" : "secondary"}>{ISSUE_LABELS[issue.type] ?? issue.type}</Badge>,
							issue.detail || "—",
							day(issue.firstSeen),
							issue.collection && issue.entryId ? (
								<TextLink href={contentHref(issue.collection, issue.entryId)}>Edit</TextLink>
							) : /^https?:\/\//.test(issue.url) ? (
								<TextLink href={issue.url}>Open</TextLink>
							) : null,
						],
					}))}
				/>
				{issues.length > shown.length && !type && <Note>Showing {shown.length} of {issues.length}. Pick a type to narrow the list.</Note>}
				{type && (
					<div>
						<Button size="sm" variant="secondary" onClick={() => setType("")}>Show all issues</Button>
					</div>
				)}
			</Card>
		</>
	);
}

function InternalLinks({ data: { links, issues } }: { data: Views["health"] }) {
	const [tab, setTab] = useState<(typeof LINK_TABS)[number]["value"]>("most");
	const generic = issues.filter((i) => i.data.type === "generic_anchor");
	const mostColumns = useTableColumns(MOST_LINKED_COLUMNS);
	const orphanColumns = useTableColumns(ORPHAN_COLUMNS);
	const genericColumns = useTableColumns(GENERIC_LINK_COLUMNS);
	const counts = { most: links.most.length, orphans: links.orphans.length, generic: generic.length };
	const controls = { most: mostColumns, orphans: orphanColumns, generic: genericColumns }[tab];
	const page = (p: Views["health"]["links"]["most"][number]) =>
		p.collection && p.id ? <TextLink href={contentHref(p.collection, p.id)}>{p.title || p.path}</TextLink> : p.title || p.path;
	return (
		<Card>
			<div className="flex min-w-0 items-center justify-between gap-2">
				<Tabs
					size="sm"
					className="w-fit min-w-0"
					value={tab}
					onValueChange={(value) => setTab(value as typeof tab)}
					tabs={LINK_TABS.map(({ value, label }) => ({ value, label: `${label} (${number(counts[value])})` }))}
				/>
				{counts[tab] > 0 && controls.menu && <div className="shrink-0">{controls.menu}</div>}
			</div>
			{tab === "most" && (
				<DataTable
					empty="Run the on-page check first."
					columns={MOST_LINKED_COLUMNS}
					columnControls={mostColumns}
					rows={links.most.map((p) => ({ key: p.path, cells: [page(p), p.path, <Count value={p.inbound} />] }))}
				/>
			)}
			{tab === "orphans" && (
				<PagedTable
					size={20}
					empty="No orphan pages found."
					columns={ORPHAN_COLUMNS}
					columnControls={orphanColumns}
					rows={links.orphans.map((p) => ({ key: p.path, cells: [page(p), p.path] }))}
				/>
			)}
			{tab === "generic" && (
				<PagedTable
					size={20}
					empty="No generic link text found."
					columns={GENERIC_LINK_COLUMNS}
					columnControls={genericColumns}
					rows={generic.map(({ id, data }) => ({
						key: id,
						cells: [
							data.title,
							data.detail,
							data.collection && data.entryId ? <TextLink href={contentHref(data.collection, data.entryId)}>Edit</TextLink> : null,
						],
					}))}
				/>
			)}
			<div>
				{!currentSite().auditOnly && <PageLink page="opportunities">Pages that should link to each other</PageLink>}
			</div>
			<Note>From the content of published posts, updated by the on-page check. Menus and templates are not counted.</Note>
		</Card>
	);
}
