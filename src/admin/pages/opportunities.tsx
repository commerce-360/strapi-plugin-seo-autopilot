import { MarketResearch } from "../../../strapi/admin/reports";
import { cost, CostLabel } from "../billing";
import { KeywordLabel } from "../keyword-status";
import { Badge, Button } from "@cloudflare/kumo";
import { useState, type ReactNode } from "react";
import { number, percent, position } from "../../lib/format";
import { ESTIMATE_TEXT, GROUPS, KEYWORD_FILTER_TEXT, RULES, type Group, type Metrics, type Opportunity, type OpportunityList } from "../../lib/rules";
import { useView, type Run } from "../api";
import { Pill } from "../kit";
import { queueItems } from "../opportunity-queue";
import { ActionButton, Actions, Card, Count, Note, Page, ScoreBadge, SelectTable, Source } from "../ui";

export function Opportunities() {
	const { data, error, busy, run } = useView("opportunities");
	return (
		<Page
			data={data}
			error={error}
			actions={data && (
				<>
					{data.gsc && <ActionButton title="Sync Search Console" id="sync_now" busy={busy} run={run}>Sync</ActionButton>}
					<ActionButton title={cost.keywords} id="keywords_refresh" busy={busy} run={run}><CostLabel>Refresh</CostLabel></ActionButton>
					<ActionButton title="Run site audit" id="onpage_run" busy={busy} run={run}>Audit</ActionButton>
					{data.unscored > 0 && (
						<ActionButton title={cost.ai} id="keywords_score" busy={busy} run={run}><CostLabel>Score</CostLabel></ActionButton>
					)}
				</>
			)}
		>
			{(data) => (
				<>
					<MarketResearch pilot={data.pilot} view="opportunities"/>
{(Object.keys(GROUPS) as Group[]).map((group) => (
						<Card key={group} title={GROUPS[group]}>
							{data.lists
								.filter((list) => RULES[list.rule].group === group)
								.map((list) => (
									<RuleList key={list.rule} list={list} busy={busy} run={run} />
								))}
						</Card>
					))}
					<Note>{KEYWORD_FILTER_TEXT}</Note>
					<Note>{ESTIMATE_TEXT}</Note>
				</>
			)}
		</Page>
	);
}

interface Column {
	label: string;
	value: (item: Opportunity) => number | string | null | undefined;
	show: (value: number | string) => ReactNode;
}

const count = (value: number | string) => <Count value={Number(value)} from={1_000} />;
const plain = (value: number | string) => value;
const metric = (label: string, key: keyof Metrics, show: Column["show"] = plain): Column => ({
	label,
	value: (item) => item.metrics[key],
	show,
});

/** In table order. A list shows the columns at least one of its rows has a value for. */
const COLUMNS: Column[] = [
	// One keyword per row needs no count.
	{ label: "Keywords", value: (item) => ((item.metrics.count ?? 1) > 1 ? item.metrics.count : undefined), show: count },
	metric("Searches", "searches", count),
	metric("Impressions", "impressions", count),
	metric("Clicks", "clicks", count),
	metric("Click rate", "ctr", (v) => percent(Number(v))),
	metric("Change", "change", (v) => `${Number(v) > 0 ? "+" : ""}${v}%`),
	metric("Position", "position", (v) => position(Number(v))),
	metric("Difficulty", "difficulty", (value) => (
		<Pill tone={Number(value) < 30 ? "green" : Number(value) < 60 ? "orange" : "red"}>{value}</Pill>
	)),
	metric("Relevance", "relevance", (value) => <ScoreBadge score={Number(value)} title="Relevance to your site, out of 100" />),
	metric("Intent", "intent"),
	metric("Updated", "updated"),
	{ label: "Est. clicks", value: (item) => item.gain, show: (v) => <Count value={Number(v)} prefix="+" from={1_000} /> },
];

const has = (value: unknown) => value !== null && value !== undefined && value !== "";

function RuleList({ list, busy, run }: { list: OpportunityList; busy: string; run: Run }) {
	const [open, setOpen] = useState(false);
	const rule = RULES[list.rule];
	const columns = COLUMNS.filter((column) => list.items.some((item) => has(column.value(item))));
	const notes = list.items.some((item) => item.note);
	const headers = ["What", ...columns.map((column) => column.label), ...(notes ? ["Note"] : []), "Action"];
	const save = async (keys: string[], clear: () => void) => {
		const picked = list.items.filter((item) => keys.includes(item.key)).flatMap((item) =>
			item.keywords.map((keyword) => ({
				keyword,
				// A grouped row's numbers cover all its keywords, so they are not saved for any one.
				...(item.keywords.length === 1
					? { volume: item.metrics.searches ?? null, difficulty: item.metrics.difficulty ?? null, intent: item.metrics.intent ?? null }
					: {}),
			})),
		);
		const result = await run("list_add_many", { values: { items: JSON.stringify(picked), list: rule.title } });
		if (result?.type === "success") clear();
	};
	const queue = async (items: ReturnType<typeof queueItems>, clear: () => void) => {
		const result = await run("queue_add", { values: { items: JSON.stringify(items) } });
		if (result?.type === "success") clear();
	};
	return (
		<div className="flex flex-col gap-3 border-b border-kumo-line pb-4">
			<div className="flex flex-wrap items-center gap-3">
				<div className="flex min-w-0 flex-1 flex-col gap-1">
					<span className="flex flex-wrap items-center gap-2 text-sm font-medium text-kumo-default">
						<Button
							type="button"
							variant="ghost"
							className={`h-auto p-0 hover:bg-transparent hover:underline ${open ? "text-kumo-link" : "text-kumo-default"}`}
							aria-expanded={open}
							onClick={() => setOpen(!open)}
						>
							{rule.title}
						</Button>
						<Badge variant={list.total ? "success" : "secondary"}>{number(list.total)}</Badge>
						<Source>{rule.source}</Source>
					</span>
					<Note>{rule.text}</Note>
				</div>
			</div>
			{open && (
				<>
					<SelectTable
						size={10}
						empty="Nothing found."
						columns={headers}
						columnControls={{ visible: headers.map((label, index) => ({ label, index })), menu: null }}
						rows={list.items.map((item) => ({
							key: item.key,
							label: item.subject,
							cells: [
								<KeywordLabel keyword={item.subject} keywords={item.keywords} />,
								...columns.map((column) => {
									const value = column.value(item);
									// A row without a count of its own covers one keyword.
									if (column.label === "Keywords" && !has(value)) return 1;
									return has(value) ? column.show(value!) : "—";
								}),
								...(notes ? [item.note || "—"] : []),
								<Actions actions={item.actions} busy={busy} run={run} />,
							],
							sort: [
								item.subject,
								...columns.map((column) => column.value(item) ?? (column.label === "Keywords" ? 1 : null)),
								...(notes ? [item.note || null] : []),
								undefined,
							],
						}))}
						actions={(keys, clear) => {
							const keywords = list.items.filter((item) => keys.includes(item.key)).reduce((sum, item) => sum + item.keywords.length, 0);
							const writable = queueItems(list.items.filter((item) => keys.includes(item.key)));
							return (
								<>
									{writable.length > 0 && (
										<Button variant="primary" loading={busy === "queue_add:"} disabled={Boolean(busy)} onClick={() => void queue(writable, clear)}>
											Add {number(writable.length)} to queue
										</Button>
									)}
									{keywords > 0 && (
										<Button variant="secondary" loading={busy === "list_add_many:"} disabled={Boolean(busy)} onClick={() => void save(keys, clear)}>
											Save {number(keywords)} keyword{keywords === 1 ? "" : "s"} to a list
										</Button>
									)}
									{writable.length < keys.length && (
										<Note>{number(keys.length - writable.length)} selected row(s) have nothing the writer can do.</Note>
									)}
								</>
							);
						}}
					/>
					{list.total > list.items.length && <Note>The top {list.items.length} are listed.</Note>}
				</>
			)}
		</div>
	);
}
