import { useState } from "react";
import { AUDIT_CATEGORIES, auditCategories, issueCount, issueTotals, TOP_AUDIT_ISSUE_LIMIT, topAuditIssues } from "../../../lib/audit";
import { number } from "../../../lib/format";
import { Note } from "../../ui";
import { AuditInsights, IssuesByCategory, PageHealthOverview, SummaryCards, TopIssues } from "./cards";
import { AuditDetails, CrawlPages, HistoricalAudit, IssueDetails, ScoreDetails } from "./details";
import { AUDIT_STYLES } from "./styles";
import { IssuesTrend } from "./trend";
import type { AuditPanel, DashboardProps, IssueFilter } from "./types";
import { auditDashboardData, difference } from "./utils";

export function SiteAuditDashboard({ data }: DashboardProps) {
	const [panel, setPanel] = useState<AuditPanel | null>(null);
	const [selected, setSelected] = useState<IssueFilter>();
	const { archive, legacy, currentIssues } = auditDashboardData(data);
	const crawlIssues = currentIssues ? data.issues.filter(({ data }) => data.level === "crawl") : [];
	const latest = archive.runs.at(-1);
	const previous = archive.runs.at(-2);
	const report = latest && archive.report?.runId === latest.id ? archive.report : null;
	const savedTopIssues = report?.topIssues ?? [];
	const topIssues = savedTopIssues.length >= TOP_AUDIT_ISSUE_LIMIT ? savedTopIssues : [
		...savedTopIssues,
		...topAuditIssues(crawlIssues.map(({ data }) => data)).filter(({ type, severity }) => (
			!savedTopIssues.some((issue) => issue.type === type && issue.severity === severity)
		)),
	].slice(0, TOP_AUDIT_ISSUE_LIMIT);
	const fallback = latest ? null : legacy;
	const score = latest ? latest.score : fallback?.score ?? null;
	const categories = latest?.categories ?? auditCategories(crawlIssues.map(({ data }) => data));
	const counts = latest || fallback ? issueTotals(categories) : null;
	const comparable = latest && previous && !latest.partial && !previous.partial && latest.coverage === previous.coverage;
	const priorCounts = comparable ? issueTotals(previous.categories) : null;
	const scoreDelta = comparable ? difference(score, previous.score) : null;
	const pages = report?.pages ?? null;
	const openIssues = (filter: IssueFilter) => {
		setSelected(filter);
		setPanel({ kind: "issues", filter });
	};

	const largest = [...AUDIT_CATEGORIES].sort((a, b) => issueCount(categories[b.key]) - issueCount(categories[a.key]))[0]!;
	const largestCount = issueCount(categories[largest.key]);
	const insights: string[] = [];
	if (scoreDelta) insights.push(`Site health ${scoreDelta > 0 ? "improved" : "dropped"} by ${number(Math.abs(scoreDelta))} ${Math.abs(scoreDelta) === 1 ? "point" : "points"} since the previous comparable crawl.`);
	if (largestCount) insights.push(`${largest.label} has the most findings (${number(largestCount)}).`);
	if (counts?.error) insights.push(`Start with the ${number(counts.error)} ${counts.error === 1 ? "error" : "errors"}, then review warnings.`);
	if (counts && !issueCount(counts) && !latest?.partial) insights.push("The crawl found no outstanding issues.");

	return (
		<div className="sa-stack sa-audit">
			<style>{AUDIT_STYLES}</style>
			{/* <TaskNote label="Crawl task" status={data.tasks.crawl} /> */}
			{latest?.partial && <Note>Some crawl sections could not be collected. The dashboard reflects the available results.</Note>}
			{latest && previous && !comparable && <Note>The previous crawl had different coverage or incomplete results. Changes in issue counts and score are hidden.</Note>}
			{fallback && <Note>Issue totals reflect the saved details from the previous crawl. New crawls add a page report and trend history.</Note>}
			<SummaryCards score={score} counts={counts} pages={latest?.pageCount ?? fallback?.pages ?? null} previous={priorCounts}
				previousScore={comparable ? previous.score : null} previousPages={previous?.pageCount ?? null} partial={latest?.partial ?? false}
				openIssues={openIssues} openPages={() => setPanel({ kind: "pages" })} openScore={() => setPanel({ kind: "score" })}
			/>
			<div className="sa-audit-main">
				<IssuesByCategory categories={categories} counts={counts} selected={selected} open={openIssues} />
				<IssuesTrend runs={archive.runs} open={(audit) => setPanel({ kind: "history", audit })} />
			</div>
			<div className="sa-audit-lower">
				<TopIssues issues={topIssues} available={counts !== null} partial={latest?.partial ?? false} open={openIssues} />
				<div className="sa-stack">
					<PageHealthOverview pages={pages} />
					<AuditInsights notes={insights} />
				</div>
			</div>
			<AuditDetails panel={panel} close={() => setPanel(null)}>
				{panel?.kind === "score" && <ScoreDetails />}
				{panel?.kind === "issues" && <IssueDetails issues={crawlIssues} filter={panel.filter} categories={categories} available={currentIssues} onFilter={openIssues} />}
				{panel?.kind === "pages" && <CrawlPages pages={pages} />}
				{panel?.kind === "history" && <HistoricalAudit audit={panel.audit} />}
			</AuditDetails>
		</div>
	);
}
