import { MarketResearch } from "../../../strapi/admin/reports";
import { cost, CostLabel } from "../billing";
import { KeywordLabel } from "../keyword-status";
import { Badge, Button, InputGroup, Select, Tabs } from "@cloudflare/kumo";
import { ArrowsClockwiseIcon, PlusIcon, TrashIcon } from "@phosphor-icons/react";
import { useRef, useState, type FormEvent } from "react";
import { day, effort, MAX_COMPETITORS, number, show } from "../../lib/format";
import { INTENTS } from "../../lib/keywords";
import type { SharedKeyword } from "../../types";
import type { Views } from "../../views";
import { openWriter, useView, type Run } from "../api";
import { TrafficChart } from "../charts";
import { useTableColumns } from "../table-columns";
import { CompetitorRankAction, SuggestedCompetitors } from "./suggested-competitors";
import { ActionButton, Card, DataTable, Note, Page, PageShortcut, PagedTable, PageLink, ScoreBadge, TextLink } from "../ui";

const LIKELIHOOD = "How likely a competitor, out of 100";
const COMPETITOR_COLUMNS = ["Domain", "Likelihood", "Common keywords", "Keyword gap", "Est. traffic", "Domain rank", "Traffic share", "Updated", "Action"];
const KEYWORD_COLUMNS = ["Keyword", "Volume", "Effort", "Intent"];
const GAP_COLUMNS = [...KEYWORD_COLUMNS, "Action"];
const COMMON_COLUMNS = [...KEYWORD_COLUMNS, "Their position", "Your position", "Difference"];

interface Props {
	data: Views["competitors"];
	busy: string;
	run: Run;
}

export function Competitors() {
	const { data, error, busy, run } = useView("competitors");
	return (
		<Page data={data} error={error}>
			{(data) => <><MarketResearch pilot={data.pilot} view="competitors"/><Content data={data} busy={busy} run={run} /></>}
		</Page>
	);
}

/** Who ranks higher, and by how many places. */
function Difference({ theirs, ours }: { theirs?: number | null; ours?: number | null }) {
	if (!theirs || !ours) return <span>—</span>;
	const ahead = theirs - ours;
	return (
		<span className={ahead > 0 ? "text-kumo-success" : ahead < 0 ? "text-kumo-danger" : undefined}>
			{ahead > 0 ? `You, by ${ahead}` : ahead < 0 ? `Them, by ${-ahead}` : "Level"}
		</span>
	);
}

type List = "gap" | "common";

function Content({ data, busy, run }: Props) {
	const { competitors, domain: own, ranks, scores, targetDomain, intersect } = data;
	const [intent, setIntent] = useState("all");
	const [difficulty, setDifficulty] = useState("all");
	const [selected, setSelected] = useState<{ domain: string; list: List }>({ domain: "", list: "gap" });
	const [domain, setDomain] = useState("");
	const keywordHeading = useRef<HTMLHeadingElement>(null);
	const competitorColumns = useTableColumns(COMPETITOR_COLUMNS);
	const gapColumns = useTableColumns(GAP_COLUMNS);
	const commonColumns = useTableColumns(COMMON_COLUMNS);
	const current = competitors.find((c) => c.domain === selected.domain) ?? competitors[0];
	const gap = selected.list === "gap";
	const keywordColumns = gap ? gapColumns : commonColumns;
	const full = competitors.length >= MAX_COMPETITORS;
	// Share of the estimated traffic of our site and the saved competitors together.
	const latest = (history?: { traffic: number }[]) => history?.at(-1)?.traffic ?? 0;
	const total = latest(own?.history) + competitors.reduce((sum, c) => sum + latest(c.history), 0);
	const share = (history?: { traffic: number }[]) => (total ? `${Math.round((latest(history) / total) * 100)}%` : "—");
	const listed: SharedKeyword[] = current ? (gap ? current.gap : (current.common ?? [])) : [];
	const keywords = listed
		.map((k, index) => ({ k, index }))
		.filter(({ k }) => intent === "all" || k.intent === intent)
		.filter(({ k }) => difficulty === "all" || (k.difficulty !== null && k.difficulty < Number(difficulty)));
	const add = async (event: FormEvent) => {
		event.preventDefault();
		const result = await run("competitor_add", { values: { domain } });
		if (result?.domain) {
			setDomain("");
			setSelected({ domain: result.domain, list: "gap" });
		}
	};
	const view = (domain: string, list: List, count: number) => (
		<Button
			type="button"
			variant="ghost"
			className="h-auto p-0 font-normal underline hover:bg-transparent"
			aria-label={`View ${number(count)} ${list === "common" ? "common keywords" : "keyword gaps"} for ${domain}`}
			onClick={() => {
				setSelected({ domain, list });
				requestAnimationFrame(() => {
					keywordHeading.current?.focus({ preventScroll: true });
					keywordHeading.current?.scrollIntoView({ block: "start" });
				});
			}}
		>
			{number(count)}
		</Button>
	);
	return (
		<>
			<Card title="Estimated organic traffic">
				<TrafficChart
					domains={[
						...(own ? [{ name: `${own.domain} (you)`, history: own.history }] : []),
						...competitors.map((c) => ({ name: c.domain, history: c.history })),
					]}
				/>
				<div>
					<ActionButton title={cost.estimate} id="overview_refresh" busy={busy} run={run}><CostLabel>Refresh your estimate</CostLabel></ActionButton>
				</div>
			</Card>
			<Card>
				<div className="flex flex-wrap items-center justify-between gap-2">
					<h2 className="text-base font-medium text-kumo-default">Competitors</h2>
					<div className="flex min-w-0 flex-wrap items-center gap-2">
						{!full && (
							<>
								<form className="min-w-0" onSubmit={(e) => void add(e)}>
									<InputGroup size="sm">
										<InputGroup.Input aria-label="Competitor domain" placeholder="example.com" value={domain} onChange={(e) => setDomain(e.target.value)} />
										<InputGroup.Addon align="end">
											<InputGroup.Button
												type="submit"
												size="xs"
												variant="primary"
												shape="square"
												icon={PlusIcon}
												aria-label="Add competitor"
												loading={busy === "competitor_add:"}
												disabled={Boolean(busy)}
											/>
										</InputGroup.Addon>
									</InputGroup>
								</form>
							</>
						)}
						{full && <CompetitorRankAction busy={busy} run={run} />}
						{competitors.length > 0 && competitorColumns.menu}
					</div>
				</div>
				<DataTable
					empty="No competitors yet."
					columns={COMPETITOR_COLUMNS}
					columnControls={competitorColumns}
					rows={competitors.map((c) => ({
						key: c.domain,
						cells: [
							c.domain,
							<ScoreBadge score={scores[c.domain]} title={LIKELIHOOD} />,
							view(c.domain, "common", c.commonCount),
							view(c.domain, "gap", c.gapCount),
							c.history.length ? number(c.history.at(-1)!.traffic) : "—",
							show(ranks[c.domain]),
							share(c.history),
							day(c.updatedAt),
							<div className="flex gap-2">
								<Button
									type="button"
									size="sm"
									variant="secondary"
									shape="square"
									icon={ArrowsClockwiseIcon}
									title="Refresh competitor"
									aria-label={`Refresh ${c.domain}`}
									loading={busy === `competitor_refresh:${c.domain}`}
									disabled={Boolean(busy)}
									onClick={() => void run("competitor_refresh", { value: c.domain })}
								/>
								<Button
									type="button"
									size="sm"
									variant="secondary-destructive"
									shape="square"
									icon={TrashIcon}
									title="Remove competitor"
									aria-label={`Remove ${c.domain}`}
									loading={busy === `competitor_remove:${c.domain}`}
									disabled={Boolean(busy)}
									onClick={() => void run("competitor_remove", { value: c.domain })}
								/>
							</div>,
						],
					}))}
				/>
				<Note>
					Up to {MAX_COMPETITORS}. Adding or refreshing one makes three billed requests.
					{own && competitors.length > 0 && ` Your share of traffic (${targetDomain}): ${share(own.history)}.`}
				</Note>

			</Card>
			{!full && <Card><SuggestedCompetitors data={data} busy={busy} run={run} /></Card>}
			{current && (
				<Card>
					<div className="flex flex-wrap items-center gap-2">
						<h2 ref={keywordHeading} tabIndex={-1} className="scroll-mt-4 text-base font-medium text-kumo-default">{current.domain}</h2>
						<div className="ms-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
							<Tabs
								size="sm"
								className="w-fit max-w-full"
								value={selected.list}
								onValueChange={(list) => setSelected({ domain: current.domain, list: list as List })}
								tabs={[
									{ value: "gap", label: "Keyword gap" },
									{ value: "common", label: "Common keywords" },
								]}
							/>
							<Select size="sm" aria-label="Intent" value={intent} onValueChange={(v) => setIntent(String(v))} items={{ all: "Any intent", ...Object.fromEntries(INTENTS.map((i) => [i, i])) }} />
							<Select size="sm" aria-label="Difficulty" value={difficulty} onValueChange={(v) => setDifficulty(String(v))} items={{ all: "Any difficulty", "15": "Under 15", "30": "Under 30", "60": "Under 60" }} />
							{keywordColumns.menu}
						</div>
					</div>
					<PagedTable
						key={`${current.domain}:${selected.list}:${intent}:${difficulty}`}
						size={25}
						empty="No keywords found."
						columns={gap ? GAP_COLUMNS : COMMON_COLUMNS}
						columnControls={keywordColumns}
						rows={keywords.map(({ k, index }) => ({
							key: `${k.keyword}:${index}`,
							cells: [
								<KeywordLabel keyword={k.keyword} />,
								k.volume === null ? "—" : number(k.volume),
								<Badge variant="secondary">{effort(k)}</Badge>,
								<Badge variant="secondary">{show(k.intent)}</Badge>,
								...(gap
									? [
											<div className="flex gap-2">
												<Button size="sm" variant="secondary" onClick={() => openWriter({ keyword: k.keyword })}>Write</Button>
												<ActionButton
													id="list_add"
													value={k.keyword}
													busy={busy}
													run={(id) => run(id, { value: k.keyword, values: { list: `Gap: ${current.domain}`, keyword: k.keyword, volume: k.volume, difficulty: k.difficulty, intent: k.intent } })}
												>
													Save
												</ActionButton>
											</div>,
										]
									: [show(k.theirs), show(k.ours), <Difference theirs={k.theirs} ours={k.ours} />]),
							],
						}))}
					/>
				</Card>
			)}
			{intersect && (
				<Card title="Link intersect">
					<PagedTable
						size={20}
						empty="None found yet. It needs two competitors and a backlink refresh."
						columns={["Domain", "Rank", "Links to"]}
						rows={intersect.map((d) => ({
							key: d.domain,
							cells: [<TextLink href={`https://${d.domain}`}>{d.domain}</TextLink>, number(d.rank), d.competitors.join(", ")],
						}))}
					/>
					<div>
						<PageLink page="backlinks">Refresh on Backlinks</PageLink>
					</div>
				</Card>
			)}
		</>
	);
}
