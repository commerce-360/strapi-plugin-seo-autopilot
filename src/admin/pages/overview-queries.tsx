import { Button, DropdownMenu, Tabs } from "@cloudflare/kumo";
import { useState } from "react";
import { number, position } from "../../lib/format";
import { RULES, type OpportunityList, type Rule } from "../../lib/rules";
import type { Views } from "../../views";
import type { Run } from "../api";
import { KeywordLabel } from "../keyword-status";
import { queueItems, saveableKeywords } from "../opportunity-queue";
import { readOverviewTabs, saveOverviewTabs } from "./overview-opportunity-storage";
import { KEYWORD_COLUMNS, keywordCells } from "../keyword-columns";
import { useTableColumns } from "../table-columns";
import { Card, DataTable, Note, PageLink, SelectTable } from "../ui";

const QUERIES = "queries";

const METRICS = [
	{ label: "Volume", value: (item: OpportunityList["items"][number]) => item.metrics.searches, format: number },
	{ label: "Difficulty", value: (item: OpportunityList["items"][number]) => item.metrics.difficulty, format: number },
	{ label: "Position", value: (item: OpportunityList["items"][number]) => item.metrics.position, format: position },
	{ label: "Est. extra clicks", value: (item: OpportunityList["items"][number]) => item.gain, format: (value: number) => `+${number(value)}` },
];

const OPPORTUNITY_COLUMNS = ["Opportunity", ...METRICS.map(({ label }) => label)];

export function TopQueries({ data, busy, run }: { data: Views["home"]; busy: string; run: Run }) {
	const queryColumns = useTableColumns(KEYWORD_COLUMNS);
	const opportunityColumns = useTableColumns(OPPORTUNITY_COLUMNS);
	const [active, setActive] = useState<string>(QUERIES);
	const [visible, setVisible] = useState(readOverviewTabs);
	const lists = new Map((data.queryOpportunities ?? []).map((list) => [list.rule, list]));
	const choices = (Object.keys(RULES) as Rule[]).filter((rule) => !RULES[rule].backlinks || lists.has(rule));
	const rules = visible.filter((rule) => choices.includes(rule));
	const selected = rules.find((rule) => rule === active);
	const list = selected ? lists.get(selected) : undefined;
	const columns = selected ? OPPORTUNITY_COLUMNS : KEYWORD_COLUMNS;
	const columnControls = selected ? opportunityColumns : queryColumns;
	const rows = selected ? (list?.items ?? []).map((item) => ({
		key: item.key,
		label: item.subject,
		cells: [
			<KeywordLabel keyword={item.subject} keywords={item.keywords} />,
			...METRICS.map(({ value, format }) => {
				const metric = value(item);
				return metric == null ? "—" : format(metric);
			}),
		],
	})) : data.topQueries.map((row) => ({ key: row.keyword, cells: keywordCells(row) }));

	const tabs = [
		{ value: QUERIES, label: "Top queries" },
		...rules.map((rule) => ({ value: rule, label: RULES[rule].title })),
	];
	return (
		<Card>
			<div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
				<div className="min-w-0 overflow-x-auto">
					<Tabs size="sm" className="w-fit" value={selected ?? QUERIES} onValueChange={setActive} tabs={tabs} />
				</div>
				<div className="ms-auto flex shrink-0 items-center gap-2">
					<PageLink page={selected ? "opportunities" : "keywords"}>View all →</PageLink>
					<DropdownMenu>
						<DropdownMenu.Trigger render={<Button size="sm" variant="secondary">Opportunities</Button>} />
						<DropdownMenu.Content align="end">
							{choices.map((rule) => (
								<DropdownMenu.CheckboxItem key={rule} checked={rules.includes(rule)} closeOnClick={false}
									onCheckedChange={(checked) => {
										const next = checked ? [...new Set([...visible, rule])] : visible.filter((item) => item !== rule);
										setVisible(next);
										saveOverviewTabs(next);
										if (checked) setActive(rule);
										else if (active === rule) setActive(QUERIES);
									}}>
									{RULES[rule].title}
								</DropdownMenu.CheckboxItem>
							))}
						</DropdownMenu.Content>
					</DropdownMenu>
					{columnControls.menu}
				</div>
			</div>
			{selected && <Note>{RULES[selected].text}</Note>}
			{selected ? (
				<SelectTable
					key={selected}
					empty="No opportunities found for this category."
					columns={columns}
					columnControls={columnControls}
					rows={rows}
					actions={(keys, clear) => {
						const selectedItems = (list?.items ?? []).filter((item) => keys.includes(item.key));
						const drafts = queueItems(selectedItems);
						const keywords = saveableKeywords(selectedItems);
						return (
							<>
								{drafts.length > 0 && (
									<Button size="sm" variant="primary" disabled={Boolean(busy)} loading={busy === "queue_add:"} onClick={async () => {
										const result = await run("queue_add", { values: { items: JSON.stringify(drafts) } });
										if (result?.type === "success") clear();
									}}>Add {number(drafts.length)} to queue</Button>
								)}
								{keywords.length > 0 && (
									<Button size="sm" variant="secondary" disabled={Boolean(busy)} loading={busy === "list_add_many:"} onClick={async () => {
										const result = await run("list_add_many", { values: { list: "Saved", items: JSON.stringify(keywords) } });
										if (result?.type === "success") clear();
									}}>Save {number(keywords.length)} keyword{keywords.length === 1 ? "" : "s"}</Button>
								)}
								{!drafts.length && !keywords.length && <Note>The selected rows have no keywords or writing actions.</Note>}
							</>
						);
					}}
				/>
			) : (
				<DataTable
					empty="No queries yet. Sync Search Console or refresh keywords."
					columns={columns}
					columnControls={columnControls}
					rows={rows}
				/>
			)}
		</Card>
	);
}
