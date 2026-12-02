import { Badge, Button, Input, Select, Tabs } from "@cloudflare/kumo";
import { useState, type FormEvent } from "react";
import { day, effort, MAX_COMPETITORS, number, show } from "../../lib/format";
import { INTENTS } from "../../lib/keywords";
import type { SharedKeyword } from "../../types";
import type { Views } from "../../views";
import { openWriter, useView, type Run } from "../api";
import { TrafficChart } from "../charts";
import { ActionButton, AddCompetitors, Card, DataTable, Note, Page, PagedTable, PageLink, SelectTable, ScoreBadge, Source, TextLink } from "../ui";

const LIKELIHOOD = "How likely a competitor, out of 100";

interface Props {
	data: Views["competitors"];
	busy: string;
	run: Run;
}

export function Competitors() {
	const { data, error, busy, run } = useView("competitors");
	return (
		<Page data={data} error={error}>
			{(data) => <Content data={data} busy={busy} run={run} />}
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

function Content({ data: { competitors, domain: own, suggested, scores, targetDomain, intersect }, busy, run }: Props) {
	const [intent, setIntent] = useState("all");
	const [difficulty, setDifficulty] = useState("all");
	const [selected, setSelected] = useState<{ domain: string; list: List }>({ domain: "", list: "gap" });
	const [domain, setDomain] = useState("");
	const current = competitors.find((c) => c.domain === selected.domain) ?? competitors[0];
	const gap = selected.list === "gap";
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
		<Button size="sm" variant="secondary" onClick={() => setSelected({ domain, list })}>
			{number(count)} · View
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
					<ActionButton id="overview_refresh" busy={busy} run={run}>Refresh your estimate (billed)</ActionButton>
				</div>
			</Card>
			<Card title="Competitors">
				<DataTable
					empty="No competitors yet."
					columns={["Domain", "Likelihood", "Common keywords", "Keyword gap", "Est. traffic", "Traffic share", "Updated", "Action"]}
					rows={competitors.map((c) => ({
						key: c.domain,
						cells: [
							c.domain,
							<ScoreBadge score={scores[c.domain]} title={LIKELIHOOD} />,
							view(c.domain, "common", c.commonCount),
							view(c.domain, "gap", c.gapCount),
							c.history.length ? number(c.history.at(-1)!.traffic) : "—",
							share(c.history),
							day(c.updatedAt),
							<div className="flex gap-2">
								<ActionButton id="competitor_refresh" value={c.domain} busy={busy} run={run}>Refresh</ActionButton>
								<ActionButton id="competitor_remove" value={c.domain} busy={busy} run={run}>Remove</ActionButton>
							</div>,
						],
					}))}
				/>
				{!full && (
					<form className="flex flex-wrap items-end gap-3" onSubmit={(e) => void add(e)}>
						<div className="flex min-w-0 flex-1 flex-col">
							<Input label="Competitor domain" placeholder="example.com" value={domain} onChange={(e) => setDomain(e.target.value)} />
						</div>
						<Button type="submit" variant="primary" loading={busy === "competitor_add:"} disabled={Boolean(busy)}>Add competitor</Button>
						<ActionButton id="competitor_suggest" busy={busy} run={run}>Suggest competitors (billed)</ActionButton>
					</form>
				)}
				<Note>
					Up to {MAX_COMPETITORS}. Adding or refreshing one makes three billed requests.
					{own && competitors.length > 0 && ` Your share of traffic (${targetDomain}): ${share(own.history)}.`}
				</Note>
				{!full && suggested.length > 0 && (
					<SelectTable
						empty=""
						columns={["Suggested domain", "Likelihood", "Shared keywords"]}
						rows={suggested.map((s) => ({
							key: s.domain,
							cells: [s.domain, <ScoreBadge score={s.score} title={LIKELIHOOD} />, s.shared === null ? <Source>AI</Source> : number(s.shared)],
						}))}
						actions={(domains, clear) => (
							<AddCompetitors domains={domains} room={MAX_COMPETITORS - competitors.length} busy={busy} run={run} done={clear} />
						)}
					/>
				)}
			</Card>
			{current && (
				<Card title={current.domain}>
					<Tabs
						value={selected.list}
						onValueChange={(list) => setSelected({ domain: current.domain, list: list as List })}
						tabs={[
							{ value: "gap", label: "Keyword gap" },
							{ value: "common", label: "Common keywords" },
						]}
					/>
					<div className="flex flex-wrap gap-3">
						<Select aria-label="Intent" value={intent} onValueChange={(v) => setIntent(String(v))} items={{ all: "Any intent", ...Object.fromEntries(INTENTS.map((i) => [i, i])) }} />
						<Select aria-label="Difficulty" value={difficulty} onValueChange={(v) => setDifficulty(String(v))} items={{ all: "Any difficulty", "15": "Under 15", "30": "Under 30", "60": "Under 60" }} />
					</div>
					<PagedTable
						key={`${current.domain}:${selected.list}:${intent}:${difficulty}`}
						size={25}
						empty="No keywords found."
						columns={["Keyword", "Volume", "Effort", "Intent", ...(gap ? ["Action"] : ["Their position", "Your position", "Difference"])]}
						rows={keywords.map(({ k, index }) => ({
							key: `${k.keyword}:${index}`,
							cells: [
								k.keyword,
								show(k.volume),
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
