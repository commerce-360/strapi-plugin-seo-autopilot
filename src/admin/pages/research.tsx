import { Badge, Button, Input, Tabs } from "@cloudflare/kumo";
import { useState, type FormEvent } from "react";
import { day, effort, MAX_COMPETITORS, number, show } from "../../lib/format";
import type { TopicState } from "../../services/research";
import type { Views } from "../../views";
import { useView, type Run } from "../api";
import { TrafficChart } from "../charts";
import { ActionButton, Card, DataTable, Note, Page } from "../ui";

const TABS = [
	{ value: "keywords", label: "Keyword research" },
	{ value: "map", label: "Topic map" },
	{ value: "competitors", label: "Competitors" },
	{ value: "ai", label: "AI visibility" },
];

interface Props {
	data: Views["research"];
	busy: string;
	run: Run;
}

export function Research() {
	const { data, error, busy, run } = useView("research");
	const [tab, setTab] = useState("keywords");
	return (
		<Page
			subtitle={data && `${data.targetDomain || "no public domain"} · location ${data.locationCode}, ${data.languageCode}`}
			data={data}
			error={error}
		>
			{(data) => {
				const props = { data, busy, run };
				return (
					<>
						<Tabs value={tab} onValueChange={setTab} tabs={TABS} />
						{tab === "keywords" && <Keywords {...props} />}
						{tab === "map" && <TopicMap {...props} />}
						{tab === "competitors" && <Competitors {...props} />}
						{tab === "ai" && <Visibility {...props} />}
					</>
				);
			}}
		</Page>
	);
}

const STATES: Record<TopicState, string> = { covered: "Covered", weak: "Weak", gap: "Gap" };

const stateBadge = (state: TopicState) => (
	<Badge variant={state === "covered" ? "success" : state === "gap" ? "error" : "secondary"}>{STATES[state]}</Badge>
);

function Topics({ topics, empty, busy, run }: { topics: Views["research"]["topics"]; empty: string; busy: string; run: Run }) {
	return (
		<DataTable
			empty={empty}
			columns={["Topic", "Keywords", "Volume", "Difficulty", "Intent", "We rank", "Action"]}
			rows={topics.map((topic) => ({
				key: topic.key,
				cells: [
					topic.name,
					<details>
						<summary className="cursor-pointer">{topic.keywords.length}</summary>
						<Note>{topic.keywords.join(", ")}</Note>
					</details>,
					number(topic.volume),
					show(topic.difficulty),
					<Badge variant="secondary">{show(topic.intent)}</Badge>,
					<div className="flex flex-col gap-1">
						{stateBadge(topic.state)}
						{topic.position !== null && <Note>{topic.path} at {topic.position.toFixed(1)}</Note>}
					</div>,
					<ActionButton id="write_topic" value={topic.key} busy={busy} run={run}>Write</ActionButton>,
				],
			}))}
		/>
	);
}

function Keywords({ data: { research, topics }, busy, run }: Props) {
	const [query, setQuery] = useState("");
	const submit = (event: FormEvent) => {
		event.preventDefault();
		void run("research_run", { values: { query } });
	};
	const latest = research ? topics.filter((t) => t.key.startsWith(`${research.id}|`)) : [];
	return (
		<Card>
			<form className="flex flex-wrap items-end gap-3" onSubmit={submit}>
				<div className="flex min-w-0 flex-1 flex-col">
					<Input label="Seed keyword or competitor URL" value={query} onChange={(e) => setQuery(e.target.value)} />
				</div>
				<Button type="submit" variant="primary" loading={busy === "research_run:"} disabled={Boolean(busy)}>Research (billed)</Button>
			</form>
			{research && <Note>"{research.data.seed}", {day(research.data.createdAt)}</Note>}
			<Topics topics={latest} empty="No research yet." busy={busy} run={run} />
			{research && research.data.serp.length > 0 && (
				<details>
					<summary className="cursor-pointer text-sm font-medium text-kumo-default">Top 5 competitors and questions</summary>
					<div className="mt-3 flex flex-col gap-3">
						<DataTable
							empty="No results."
							columns={["#", "Title", "URL"]}
							rows={research.data.serp.map((r) => ({ key: r.url, cells: [r.rank, r.title, r.url] }))}
						/>
						{research.data.questions.length > 0 && <Note>People also ask: {research.data.questions.join(" · ")}</Note>}
					</div>
				</details>
			)}
		</Card>
	);
}

function TopicMap({ data: { topics }, busy, run }: Props) {
	return (
		<>
			{(["gap", "weak", "covered"] as const).map((state) => {
				const group = topics.filter((t) => t.state === state);
				return (
					<Card key={state} title={`${STATES[state]} (${group.length})`}>
						<Topics topics={group} empty="None." busy={busy} run={run} />
					</Card>
				);
			})}
			<Note>From your last 10 keyword searches. Gap: no page of yours ranks (Search Console). Weak: best position below 20.</Note>
		</>
	);
}

type List = "gap" | "common";

function Competitors({ data: { competitors, domain: own, suggested }, busy, run }: Props) {
	const [selected, setSelected] = useState<{ domain: string; list: List }>({ domain: "", list: "gap" });
	const [domain, setDomain] = useState("");
	const current = competitors.find((c) => c.domain === selected.domain) ?? competitors[0];
	const gap = selected.list === "gap";
	const full = competitors.length >= MAX_COMPETITORS;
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
					columns={["Domain", "Common keywords", "Keyword gap", "Est. traffic", "Updated", "Action"]}
					rows={competitors.map((c) => ({
						key: c.domain,
						cells: [
							c.domain,
							view(c.domain, "common", c.commonCount),
							view(c.domain, "gap", c.gapCount),
							c.history.length ? number(c.history.at(-1)!.traffic) : "—",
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
				<Note>Up to {MAX_COMPETITORS}. Adding or refreshing one makes three billed requests.</Note>
				{!full && suggested.length > 0 && (
					<DataTable
						empty=""
						columns={["Suggested domain", "Shared keywords", "Action"]}
						rows={suggested
							.filter((s) => !competitors.some((c) => c.domain === s.domain))
							.map((s) => ({
								key: s.domain,
								cells: [s.domain, number(s.shared), <ActionButton id="competitor_add" value={s.domain} busy={busy} run={run}>Add</ActionButton>],
							}))}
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
					<DataTable
						empty="No keywords found."
						columns={["Keyword", "Volume", "Effort", "Intent", ...(gap ? ["Action"] : [])]}
						rows={(gap ? current.gap : (current.common ?? [])).map((k, index) => ({
							key: `${k.keyword}:${index}`,
							cells: [
								k.keyword,
								show(k.volume),
								<Badge variant="secondary">{effort(k)}</Badge>,
								<Badge variant="secondary">{show(k.intent)}</Badge>,
								...(gap
									? [<ActionButton id="write_gap" value={`${current.domain}|${index}`} busy={busy} run={run}>Write</ActionButton>]
									: []),
							],
						}))}
					/>
				</Card>
			)}
		</>
	);
}

function Visibility({ data: { visibility }, busy, run }: Props) {
	return (
		<Card title="Mentions in AI answers">
			<Note>
				How often your domain, brand terms (Settings) and saved competitors appear in Google AI Overviews and ChatGPT answers, from DataForSEO LLM Mentions. Perplexity and AI Mode are not covered by that API.
			</Note>
			<div>
				<ActionButton id="visibility_refresh" busy={busy} run={run} primary>Refresh (billed)</ActionButton>
			</div>
			{visibility && <Note>Updated {day(visibility.updatedAt)}</Note>}
			<DataTable
				empty="Not checked yet."
				columns={["Name", "Mentions", "AI search volume", "By platform"]}
				rows={(visibility?.rows ?? []).map((row) => ({
					key: row.name,
					cells: [
						row.name,
						number(row.mentions),
						number(row.searchVolume),
						Object.entries(row.platforms).map(([name, count]) => `${name}: ${number(count)}`).join(" · ") || "—",
					],
				}))}
			/>
		</Card>
	);
}
