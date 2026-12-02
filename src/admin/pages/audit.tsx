import { Badge, Button, Meter } from "@cloudflare/kumo";
import { useState } from "react";
import { day, ISSUE_LABELS } from "../../lib/format";
import type { HealthLevel } from "../../types";
import type { Views } from "../../views";
import { contentHref, useView, type Run } from "../api";
import { ActionButton, Card, DataTable, Note, Page, PagedTable, PageLink, Stat, TaskNote, TextLink } from "../ui";

const LEVELS: { level: HealthLevel; title: string; note: string; action: string; label: string; task: "audit" | "crawl" | "speed" }[] = [
	{ level: "onpage", title: "On-page", note: "Your published content. Free, daily.", action: "onpage_run", label: "Run", task: "audit" },
	{ level: "crawl", title: "Crawl", note: "DataForSEO OnPage, up to 500 pages, monthly. Click again to collect results.", action: "crawl_run", label: "Run or collect", task: "crawl" },
	{ level: "speed", title: "Speed", note: "CrUX field data (lab run as fallback), top 20 pages by clicks, weekly. One page per click.", action: "speed_run", label: "Check next page", task: "speed" },
];

export function Audit() {
	const { data, error, busy, run } = useView("health");
	return (
		<Page data={data} error={error}>
			{(data) => <Content data={data} busy={busy} run={run} />}
		</Page>
	);
}

function Content({ data, busy, run }: { data: Views["health"]; busy: string; run: Run }) {
	const [level, setLevel] = useState<HealthLevel>("onpage");
	const [type, setType] = useState("");
	const summary = data.summaries[level];
	const current = LEVELS.find((l) => l.level === level)!;
	const issues = data.issues.filter((i) => i.data.level === level);
	const shown = issues.filter((i) => !type || i.data.type === type).slice(0, 100);
	const counts = Object.entries(summary?.counts ?? {}).sort((a, b) => b[1] - a[1]);
	return (
		<>
			<div className="grid grid-cols-1 gap-4 md:grid-cols-3">
				{LEVELS.map((item) => {
					const result = data.summaries[item.level];
					return (
						<Card key={item.level} title={item.title}>
							{result ? (
								<Meter label={`${result.pages} page(s), ${day(result.updatedAt)}`} value={result.score} max={100} customValue={`${result.score} / 100`} />
							) : (
								<Note>Not run yet.</Note>
							)}
							<Note>{item.note}</Note>
							<div className="flex flex-wrap gap-2">
								<ActionButton id={item.action} busy={busy} run={run} primary>{item.label}</ActionButton>
								<Button variant={level === item.level ? "primary" : "secondary"} onClick={() => { setLevel(item.level); setType(""); }}>
									Show issues
								</Button>
							</div>
						</Card>
					);
				})}
			</div>
			<TaskNote label={`${current.title} task`} status={data.tasks[current.task]} />
			{summary?.note && <Note>{summary.note}</Note>}
			<InternalLinks data={data} />
			<div className="grid grid-cols-1 gap-4 md:grid-cols-3">
				<Stat label="Indexed posts" value={data.inspected.indexed} />
				<Stat label="Not indexed" value={data.inspected.notIndexed} note="Details on Performance" />
				<Stat label="Not inspected yet" value={data.inspected.pending} />
			</div>
			<Card title={`${current.title} issues by type`}>
				<DataTable
					empty={summary ? "No issues found." : "Run this check first."}
					columns={["Issue", "Count", "Details"]}
					rows={counts.map(([key, count]) => ({
						key,
						cells: [
							ISSUE_LABELS[key] ?? key,
							count,
							<Button size="sm" variant="secondary" onClick={() => setType(key)}>View</Button>,
						],
					}))}
				/>
			</Card>
			<Card title={type ? (ISSUE_LABELS[type] ?? type) : "All issues"}>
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
	const generic = issues.filter((i) => i.data.type === "generic_anchor");
	const page = (p: Views["health"]["links"]["most"][number]) =>
		p.collection && p.id ? <TextLink href={contentHref(p.collection, p.id)}>{p.title || p.path}</TextLink> : p.title || p.path;
	return (
		<Card title="Internal links">
			<details>
				<summary className="cursor-pointer text-sm font-medium text-kumo-default">Most linked pages ({links.most.length})</summary>
				<div className="mt-3">
					<DataTable
						empty="Run the on-page check first."
						columns={["Page", "Path", "Pages linking to it"]}
						rows={links.most.map((p) => ({ key: p.path, cells: [page(p), p.path, p.inbound] }))}
					/>
				</div>
			</details>
			<details>
				<summary className="cursor-pointer text-sm font-medium text-kumo-default">Orphan pages ({links.orphans.length})</summary>
				<div className="mt-3">
					<PagedTable
						size={20}
						empty="No orphan pages found."
						columns={["Page", "Path"]}
						rows={links.orphans.map((p) => ({ key: p.path, cells: [page(p), p.path] }))}
					/>
				</div>
			</details>
			<details>
				<summary className="cursor-pointer text-sm font-medium text-kumo-default">Generic link text ({generic.length})</summary>
				<div className="mt-3">
					<PagedTable
						size={20}
						empty="No generic link text found."
						columns={["Page", "Links", "Action"]}
						rows={generic.map(({ id, data }) => ({
							key: id,
							cells: [
								data.title,
								data.detail,
								data.collection && data.entryId ? <TextLink href={contentHref(data.collection, data.entryId)}>Edit</TextLink> : null,
							],
						}))}
					/>
				</div>
			</details>
			<div>
				<PageLink page="opportunities">Pages that should link to each other</PageLink>
			</div>
			<Note>From the content of published posts, updated by the on-page check. Menus and templates are not counted.</Note>
		</Card>
	);
}
