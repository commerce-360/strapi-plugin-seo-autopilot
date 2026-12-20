import { Button, Dialog, InputGroup } from "@cloudflare/kumo";
import { useState, type ReactNode } from "react";
import { AUDIT_CATEGORIES, AUDIT_SEVERITIES, issueCategory, issueCount, issueTotals } from "../../../lib/audit";
import type { AuditedPage, AuditRun, AuditSeverity, CategoryCounts } from "../../../lib/audit-types";
import { day, ISSUE_LABELS, number, show } from "../../../lib/format";
import { contentHref } from "../../api";
import { Facts, Pill } from "../../kit";
import { useTableColumns } from "../../table-columns";
import { Card, Count, DataTable, Note, PagedTable, TextLink } from "../../ui";
import { AuditSelect } from "./select";
import type { AuditPanel, DashboardProps, IssueFilter } from "./types";
import { formatAuditTime, PAGE_HEALTH_LABELS, PAGE_HEALTH_TONES, SEVERITY_LABELS, SEVERITY_TONES } from "./utils";

const severityOptions = { all: "All severities", error: "Errors", warning: "Warnings", notice: "Notices" };
const categoryOptions = Object.fromEntries([["all", "All categories"], ...AUDIT_CATEGORIES.map(({ key, label }) => [key, label])]);
const healthOptions = { all: "All page health", ...PAGE_HEALTH_LABELS };
const ISSUE_COLUMNS = ["Page", "Issue", "Severity", "Detail", "First seen"];
const CRAWLED_PAGE_COLUMNS = ["Page URL", "HTTP status", "Page health"];

export function AuditDetails({ panel, close, children }: { panel: AuditPanel | null; close: () => void; children: ReactNode }) {
	const title = panel?.kind === "score" ? "How Site Health is calculated" :
		panel?.kind === "pages" ? "Pages Crawled" :
		panel?.kind === "history" ? "Historical Audit Details" : "Audit Issues";
	return (
		<Dialog.Root open={panel !== null} onOpenChange={(open) => { if (!open) close(); }}>
			<Dialog size="xl" className="sa-audit-dialog">
				<div className="sa-audit-dialog-inner">
					<Dialog.Title>{title}</Dialog.Title>
					{children}
					<div><Dialog.Close render={(props) => <Button {...props} variant="secondary">Close</Button>} /></div>
				</div>
			</Dialog>
		</Dialog.Root>
	);
}

export function ScoreDetails() {
	return (
		<>
			<Dialog.Description>
				Site Health is the domain crawl score from Treg, rounded to a whole number. The score starts at 100.
				The calculation subtracts weighted penalties for errors and warnings based on how many crawled pages they affect.
			</Dialog.Description>
			<Facts items={[["90–100", "Excellent"], ["75–89", "Good"], ["50–74", "Needs Improvement"], ["0–49", "Poor"]]} />
		</>
	);
}

export function IssueDetails({ issues, filter, categories, available, onFilter }: {
	issues: DashboardProps["data"]["issues"];
	filter: IssueFilter;
	categories: CategoryCounts;
	available: boolean;
	onFilter: (filter: IssueFilter) => void;
}) {
	const [search, setSearch] = useState("");
	const columnControls = useTableColumns(ISSUE_COLUMNS, { narrow: true });
	const query = search.trim().toLowerCase();
	const matches = issues.filter(({ data }) =>
		(!filter.category || issueCategory(data.type) === filter.category) &&
		(!filter.severity || data.severity === filter.severity) && (!filter.type || data.type === filter.type),
	);
	const rows = matches.filter(({ data }) => (
		[data.title, data.url, ISSUE_LABELS[data.type] ?? data.type, data.detail].join(" ").toLowerCase().includes(query)
	));
	const counts = filter.category ? categories[filter.category] : issueTotals(categories);
	const total = filter.severity ? counts[filter.severity] : issueCount(counts);
	return (
		<Card>
			<div className="sa-toolbar">
				<div className="sa-grow">
					<InputGroup size="sm">
						<InputGroup.Input aria-label="Search issues" placeholder="Search issues…" value={search} onChange={(event) => setSearch(event.target.value)} />
					</InputGroup>
				</div>
				<AuditSelect aria-label="Issue severity" items={severityOptions} value={filter.severity ?? "all"}
					onValueChange={(value) => onFilter({ ...filter, severity: value === "all" ? undefined : value as AuditSeverity, type: undefined })} />
				<AuditSelect aria-label="Issue category" items={categoryOptions} value={filter.category ?? "all"}
					onValueChange={(value) => onFilter({ ...filter, category: value === "all" ? undefined : value as IssueFilter["category"], type: undefined })} />
				{filter.type && (
					<Button size="sm" variant="secondary" onClick={() => onFilter({ ...filter, type: undefined })}>
						{ISSUE_LABELS[filter.type] ?? filter.type} · Clear issue type
					</Button>
				)}
				{issues.length > 0 && <div className="ms-auto shrink-0">{columnControls.menu}</div>}
			</div>
			{available && !filter.type && total > matches.length && (
				<Note><Count value={total} /> findings match these filters. Detail is available for <Count value={matches.length} />.</Note>
			)}
			<PagedTable key={`${filter.category}:${filter.severity}:${filter.type}:${query}`} size={20}
				empty={available ? "No saved issue details match this filter." : "Issue details are available after a crawl is collected for this site."}
				columns={ISSUE_COLUMNS}
				columnControls={columnControls}
				rows={rows.map(({ id, data }) => ({
					key: id,
					cells: [
						data.collection && data.entryId ? <TextLink href={contentHref(data.collection, data.entryId)}>{data.title}</TextLink> :
							/^https?:\/\//i.test(data.url) ? <TextLink href={data.url}>{data.title || data.url}</TextLink> : data.title || "—",
						ISSUE_LABELS[data.type] ?? data.type,
						<Pill tone={SEVERITY_TONES[data.severity]}>{SEVERITY_LABELS[data.severity]}</Pill>,
						<span className="sa-audit-url">{data.detail || "—"}</span>,
						day(data.firstSeen),
					],
				}))}
			/>
		</Card>
	);
}

export function CrawlPages({ pages }: { pages: AuditedPage[] | null }) {
	const [search, setSearch] = useState("");
	const [healthFilter, setHealthFilter] = useState("all");
	const columnControls = useTableColumns(CRAWLED_PAGE_COLUMNS, { narrow: true });
	const query = search.trim().toLowerCase();
	const rows = (pages ?? []).filter(({ url, health }) => (healthFilter === "all" || health === healthFilter) && url.toLowerCase().includes(query));
	return (
		<Card>
			{Boolean(pages?.length) && (
				<div className="sa-toolbar">
					<div className="sa-grow">
						<InputGroup size="sm">
							<InputGroup.Input aria-label="Search page URLs" placeholder="Search page URLs…" value={search} onChange={(event) => setSearch(event.target.value)} />
						</InputGroup>
					</div>
					<AuditSelect aria-label="Page health" items={healthOptions} value={healthFilter} onValueChange={(value) => setHealthFilter(value ?? "all")} />
					<div className="ms-auto shrink-0">{columnControls.menu}</div>
				</div>
			)}
			{pages !== null && (
				<Note>Pages with crawl errors or HTTP errors appear under With Issues. Pages with other findings appear under Needs Improvement.</Note>
			)}
			<PagedTable key={`${healthFilter}:${query}`} size={25}
				empty={pages?.length ? "No pages match these filters." : pages ? "The crawl returned no pages." : "The crawled page report is available after the next crawl is collected."}
				columns={CRAWLED_PAGE_COLUMNS}
				columnControls={columnControls}
				rows={rows.map(({ url, statusCode, health }, index) => ({
					key: `${index}:${url}`,
					cells: [
						<span className="sa-audit-url">{/^https?:\/\//i.test(url) ? <TextLink href={url}>{url}</TextLink> : url}</span>,
						show(statusCode),
						<Pill tone={PAGE_HEALTH_TONES[health]}>{PAGE_HEALTH_LABELS[health]}</Pill>,
					],
				}))}
			/>
		</Card>
	);
}

export function HistoricalAudit({ audit }: { audit: AuditRun }) {
	const totals = issueTotals(audit.categories);
	return (
		<>
			<Dialog.Description>{formatAuditTime(audit.date)}{audit.partial && " · Partial crawl report"}</Dialog.Description>
			<Facts items={[
				["Site Health", audit.score === null ? "—" : `${audit.score}/100`],
				["Pages crawled", number(audit.pageCount)],
				...AUDIT_SEVERITIES.map((severity): [string, string] => [`${SEVERITY_LABELS[severity]}s`, number(totals[severity])]),
			]} />
			<Card>
				<DataTable narrow empty="No audit results" columns={["Category", "Errors", "Warnings", "Notices", "Total"]} rows={AUDIT_CATEGORIES.map(({ key, label }) => ({
					key,
					cells: [label, ...AUDIT_SEVERITIES.map((severity) => number(audit.categories[key][severity])), number(issueCount(audit.categories[key]))],
				}))} />
			</Card>
		</>
	);
}
