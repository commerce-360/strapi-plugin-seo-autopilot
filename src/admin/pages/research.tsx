import { cost, CostLabel } from "../billing";
import { KeywordLabel } from "../keyword-status";
import { Badge, Button, Input, Select, Switch, Tabs } from "@cloudflare/kumo";
import { ChartBarIcon, ChatCircleIcon, CheckCircleIcon, SparkleIcon, XCircleIcon, CubeIcon, DownloadSimpleIcon, ListBulletsIcon, MagnifyingGlassIcon, PlusIcon, StackIcon, TargetIcon, TrophyIcon } from "@phosphor-icons/react";
import { useState, type FormEvent } from "react";
import { compact, day, number, show, signed } from "../../lib/format";
import { BAND_LABELS, bandOf, INTENTS, type KeywordRow } from "../../lib/keywords";
import type { TopicState } from "../../services/research";
import { periodStart } from "../../lib/dash";
import type { Keyword, Research as ResearchData, TrackedPost } from "../../types";
import type { Row, Views } from "../../views";
import { openWriter, useView, type Run } from "../api";
import { BandsChart, Lines, Spark } from "../charts";
import { Delta, Drawer, Facts, Kpi, NoData, Pill, Section, TONES } from "../kit";
import { useDash } from "../range";
import { useTableColumns } from "../table-columns";
import { ActionButton, Card, DataTable, Note, Page, PagedTable, SelectTable, Source, TaskNote, TextLink, useHashTab, ScoreBadge, ScoreKeywords } from "../ui";

import { KeywordWriterActions } from "./keyword-writer-actions";
import { RESEARCH_LAYOUT, SeedKeywordField } from "./research-controls";
import { ResearchHistory } from "./research-history";

const TABS = [
	{ value: "research", label: "Research" },
	{ value: "history", label: "Research history" },
	{ value: "organic", label: "Organic keywords" },
	{ value: "pages", label: "Top pages" },
	{ value: "structure", label: "Site structure" },
	{ value: "tracked", label: "Tracked" },
	{ value: "lists", label: "Lists" },
	{ value: "map", label: "Topic map" },
] as const;

interface Props {
	data: Views["keywords"];
	busy: string;
	run: Run;
}

export function KeywordTools() {
	const { data, error, busy, run } = useView("keywords");
	const [tab, setTab] = useHashTab(TABS);

	return (
		<>
			<style>{RESEARCH_LAYOUT}</style>
			<Page
				className="seo-research-page"
				subtitle={data && `Last updated ${data.refreshedAt ? day(data.refreshedAt) : "never"}`}
				data={data}
				error={error}
				sectionMenu={
					<nav className="seo-research-menu" aria-label="Keyword Research sections">
						{TABS.map(({ value, label }) => (
							<Button
								key={value}
								type="button"
								variant="ghost"
								aria-current={tab === value ? "page" : undefined}
								onClick={() => setTab(value)}
							>
								{label}
							</Button>
						))}
					</nav>
				}
			>
				{(data) => {
					const props = { data, busy, run };
					return (
						<div className="sa-stack">
							{tab === "organic" && <Organic {...props} />}
							{tab === "pages" && <TopPages {...props} />}
							{tab === "structure" && <Structure {...props} />}
							{tab === "tracked" && <Tracked {...props} />}
							{tab === "lists" && <Lists {...props} />}
							{tab === "research" && <Research {...props} />}
							{tab === "history" && <ResearchHistory renderResearch={(saved) => <Research {...props} data={{ ...data, ...saved }} saved />} />}
							{tab === "map" && <TopicMap {...props} />}
						</div>
					);
				}}
			</Page>
		</>
	);
}

const FEATURES: Record<string, string> = {
	ai_overview: "AI Overview",
	featured_snippet: "Snippet",
	people_also_ask: "Questions",
	video: "Video",
	images: "Images",
	local_pack: "Local",
	shopping: "Shopping",
};

const choices = (all: string, values: Record<string, string>) => ({ all, ...values });

const EMPTY_FILTERS = { text: "", url: "", band: "all", intent: "all", volume: "0", difficulty: "all", branded: "all", feature: "all" };

function matches(row: KeywordRow, f: typeof EMPTY_FILTERS): boolean {
	return (
		(!f.text || row.keyword.includes(f.text.toLowerCase())) &&
		(!f.url || row.path.includes(f.url)) &&
		(f.band === "all" || (f.band === "4-15" ? row.position >= 3.5 && row.position < 15.5 : String(bandOf(row.position)) === f.band)) &&
		(f.intent === "all" || row.intent === f.intent) &&
		(f.volume === "0" || (row.volume ?? 0) >= Number(f.volume)) &&
		(f.difficulty === "all" || (row.difficulty !== null && row.difficulty < Number(f.difficulty))) &&
		(f.branded === "all" || row.branded === (f.branded === "yes")) &&
		(f.feature === "all" || row.features.includes(f.feature))
	);
}

const Change = ({ value }: { value: number | null }) =>
	value === null || Math.abs(value) < 0.05 ? (
		<span>—</span>
	) : (
		<span className={value > 0 ? "text-kumo-success" : "text-kumo-danger"}>
			{value > 0 ? "+" : ""}
			{value.toFixed(1)}
		</span>
	);

/** Position history of one source, with a switch when both have data. */
function Bands({ history }: { history: Views["keywords"]["history"] }) {
	const [source, setSource] = useState(() => (history.filter((r) => r.source === "dfs").length > 1 ? "dfs" : "gsc"));
	const sources = new Set(history.map((r) => r.source));
	const shown = sources.has(source as "gsc" | "dfs") ? source : (history[0]?.source ?? "gsc");
	return (
		<Card title="Keywords by position">
			{sources.size > 1 && (
				<Tabs value={shown} onValueChange={setSource} tabs={[{ value: "dfs", label: "Treg" }, { value: "gsc", label: "Search Console" }]} />
			)}
			<BandsChart history={history.filter((r) => r.source === shown)} />
		</Card>
	);
}

function Organic({ data: { rows, scores, history, gsc, posts }, busy, run }: Props) {
	const [filters, setFilters] = useState(EMPTY_FILTERS);
	const [list, setList] = useState("Saved");
	const set = (name: keyof typeof EMPTY_FILTERS) => (value: string) => setFilters((f) => ({ ...f, [name]: value }));
	const select = (name: keyof typeof EMPTY_FILTERS, label: string, items: Record<string, string>) => (
		<Select aria-label={label} value={filters[name]} onValueChange={(v) => set(name)(String(v))} items={items} />
	);
	const shown = rows.filter((row) => matches(row, filters));
	const used = new Set(rows.flatMap((r) => r.features));
	return (
		<>
			<Bands history={history} />
			<Card title={`Organic keywords (${number(shown.length)})`}>
				<div className="flex flex-wrap items-end gap-3">
					<Input aria-label="Keyword contains" placeholder="Keyword contains" value={filters.text} onChange={(e) => set("text")(e.target.value)} />
					<Input aria-label="URL contains" placeholder="URL contains" value={filters.url} onChange={(e) => set("url")(e.target.value)} />
					{select("band", "Position", { all: "Any position", "4-15": "Positions 4-15", ...Object.fromEntries(BAND_LABELS.map((label, i) => [String(i), `Positions ${label}`])) })}
					{select("intent", "Intent", choices("Any intent", Object.fromEntries(INTENTS.map((i) => [i, i]))))}
					{select("volume", "Searches", { "0": "Any volume", "10": "10+ searches", "100": "100+ searches", "1000": "1,000+ searches" })}
					{select("difficulty", "Difficulty", { all: "Any difficulty", "15": "Under 15", "30": "Under 30", "60": "Under 60" })}
					{select("branded", "Branded", { all: "Branded or not", yes: "Branded", no: "Not branded" })}
					{select("feature", "Result features", choices("Any feature", Object.fromEntries(Object.entries(FEATURES).filter(([key]) => used.has(key)))))}
					<Button size="sm" variant="secondary" onClick={() => setFilters(EMPTY_FILTERS)}>Clear</Button>
				</div>
				<div className="flex flex-wrap items-end gap-3">
					<Input label="Save keywords to list" value={list} onChange={(e) => setList(e.target.value)} />
					<ActionButton title={cost.keywords} id="keywords_refresh" busy={busy} run={run}><CostLabel>Refresh keywords</CostLabel></ActionButton>
					<ScoreKeywords
						keywords={shown.map((r) => r.keyword).filter((k) => scores[k.toLowerCase()] === undefined)}
						busy={busy}
						run={run}
					/>
				</div>
				<PagedTable
					// A new filter starts again from the top of the list.
					key={JSON.stringify(filters)}
					empty={rows.length ? "No keyword matches these filters." : gsc ? "No data yet. Sync Search Console or refresh keywords." : "Connect Search Console in Settings, or refresh keywords."}
					columns={["Keyword", "Relevance", "Intent", "Volume", "Difficulty", "CPC", "Features", "Position", "Change", "Clicks", "Est. traffic", "URL", "Action"]}
					rows={shown.map((row) => ({
						key: row.keyword,
						cells: [
							<span className="flex flex-wrap items-center gap-2">
								<KeywordLabel keyword={row.keyword} />
								{row.branded && <Badge variant="secondary">Branded</Badge>}
							</span>,
							<ScoreBadge score={scores[row.keyword.toLowerCase()]} title="Relevance to your site, out of 100" />,
							row.intent ?? "—",
							row.volume === null ? "—" : number(row.volume),
							show(row.difficulty),
							row.cpc === null ? "—" : `$${row.cpc.toFixed(2)}`,
							<span className="flex flex-wrap gap-1">
								{row.features.filter((f) => FEATURES[f]).map((f) => (
									<Badge key={f} variant={row.citedIn.includes(f as "ai_overview") ? "success" : "secondary"}>{FEATURES[f]}</Badge>
								))}
							</span>,
							<span className="flex items-center gap-2">
								{row.position.toFixed(1)} <Source>{row.source === "gsc" ? "GSC" : "Treg"}</Source>
							</span>,
							<Change value={row.change} />,
							row.clicks === null ? "—" : number(row.clicks),
							row.traffic === null ? "—" : number(row.traffic),
							row.path || "—",
							<div className="flex gap-2">
								<ActionButton
									id="list_add"
									value={row.keyword}
									busy={busy}
									run={(id) => run(id, { value: row.keyword, values: { list, keyword: row.keyword, volume: row.volume, difficulty: row.difficulty, intent: row.intent } })}
								>
									Save
								</ActionButton>
								<ActionButton id="track_keyword" value={row.keyword} busy={busy} run={(id) => run(id, { value: row.keyword, values: { keyword: row.keyword } })}>
									Track
								</ActionButton>
								<Button size="sm" variant="secondary" onClick={() => openWriter({ keyword: row.keyword })}>Write</Button>
								<KeywordWriterActions keyword={row.keyword} busy={busy} run={run} posts={posts} path={row.path} />
							</div>,
						],
					}))}
				/>
				<Note>
					Relevance (0 to 100) is AI-judged; scoring covers up to 100 listed keywords at a time. Position, clicks and URL come from Search Console where it reports the keyword (last 28 days). Volume, difficulty, intent,
					features and estimated traffic come from Treg. A green feature cites us.
				</Note>
			</Card>
		</>
	);
}

function TopPages({ data: { pages } }: Props) {
	return (
		<Card title="Top pages">
			<PagedTable
				empty="No data yet. Sync Search Console or refresh keywords."
				columns={["Page", "Visits", "Keywords", "Top keyword", "Change"]}
				rows={pages.map((page) => ({
					key: page.path,
					cells: [
						<TextLink href={page.path}>{page.path}</TextLink>,
						<span className="flex items-center gap-2">
							{number(page.visits)} <Source>{page.estimated ? "Treg" : "GSC"}</Source>
						</span>,
						number(page.keywords),
						page.topKeyword ? <KeywordLabel keyword={page.topKeyword} /> : "—",
						page.change === null ? "—" : `${page.change > 0 ? "+" : ""}${page.change}%`,
					],
				}))}
			/>
			<Note>Visits are Search Console clicks over 28 days, or Treg's monthly estimate where Search Console has no data.</Note>
		</Card>
	);
}

function Structure({ data: { folders } }: Props) {
	return (
		<Card title="Site structure">
			<DataTable
				empty="No data yet. Sync Search Console or refresh keywords."
				columns={["Folder", "Pages", "Visits", "Keywords"]}
				rows={folders.map((f) => ({ key: f.folder, cells: [f.folder, number(f.pages), number(f.visits), number(f.keywords)] }))}
			/>
			<Note>Pages with search data, grouped by the first part of their path. Pages at the top level are under "/".</Note>
		</Card>
	);
}

function Lists({ data: { lists }, busy, run }: Props) {
	if (!lists.length) {
		return (
			<Card title="Keyword lists">
				<Note>No lists yet. Use Save on a keyword or a research topic.</Note>
			</Card>
		);
	}
	return (
		<>
			{lists.map((list) => (
				<Card key={list.id} title={`${list.name} (${list.keywords.length})`}>
					<div className="flex flex-wrap gap-2">
						<Button
							size="sm"
							variant="secondary"
							disabled={!list.keywords.length}
							onClick={() => openWriter({ keyword: list.keywords[0]!.keyword, cluster: list.keywords.map((k) => k.keyword) })}
						>
							Write from list
						</Button>
						<ActionButton title={cost.tracking} id="list_track" value={list.id} busy={busy} run={run}><CostLabel>Track all</CostLabel></ActionButton>
						<ActionButton id="list_delete" value={list.id} busy={busy} run={run}>Delete list</ActionButton>
					</div>
					<PagedTable
						size={20}
						empty="This list is empty."
						columns={["Keyword", "Volume", "Difficulty", "Intent", "Action"]}
						rows={list.keywords.map((k) => ({
							key: k.keyword,
							cells: [
								k.keyword,
								show(k.volume),
								show(k.difficulty),
								show(k.intent),
								<div className="flex gap-2">
									<Button size="sm" variant="secondary" onClick={() => openWriter({ keyword: k.keyword })}>Write</Button>
									<ActionButton
										id="list_remove"
										value={list.id}
										busy={busy}
										run={(id) => run(id, { value: list.id, values: { keyword: k.keyword } })}
									>
										Remove
									</ActionButton>
								</div>,
							],
						}))}
					/>
				</Card>
			))}
		</>
	);
}

const rank = (post: TrackedPost) =>
	!post.lastCheckedAt ? (post.taskId ? "queued" : "pending") : post.lastError && !post.history.length ? "error" : (post.position ?? "50+");

function Tracked({ data: { posts, tasks }, busy, run }: Props) {
	const tracked = posts.filter((p) => p.data.tracking);
	const others = posts.filter((p) => !p.data.tracking && p.data.entryId);
	const [editing, setEditing] = useState("");
	const keyword = (post: Row<TrackedPost>) =>
		editing === post.id ? (
			<KeywordForm post={post} busy={busy} run={run} close={() => setEditing("")} />
		) : (
			<KeywordLabel keyword={post.data.keyword}>
				<Button size="sm" variant="secondary" onClick={() => setEditing(post.id)}>{post.data.keyword || "Set keyword"}</Button>
			</KeywordLabel>
		);
	return (
		<>
			<Card title={`Tracked daily (${tracked.length})`}>
				<TaskNote label="Rank check" status={tasks.ranks} />
				<DataTable
					empty="No keyword is tracked. Track one below."
					columns={["Post", "Keyword", "Position", "7d", "30d", "AI Overview", "Action"]}
					rows={tracked.map((post) => ({
						key: post.id,
						cells: [
							post.data.entryId ? post.data.title : <Note>No post</Note>,
							// A keyword tracked on its own is its record; changing it means tracking another.
							post.data.entryId ? keyword(post) : <KeywordLabel keyword={post.data.keyword} />,
							rank(post.data),
							signed(post.data.delta7),
							signed(post.data.delta30),
							!post.data.aiOverview ? "—" : post.data.aiOverview.cited ? <Badge variant="success">Cites us</Badge> : post.data.aiOverview.present ? <Badge variant="secondary">Present</Badge> : "None",
							<ActionButton id="untrack" value={post.id} busy={busy} run={run}>Stop</ActionButton>,
						],
					}))}
				/>
				{tracked.filter((p) => p.data.lastError).slice(0, 5).map((p) => (
					<Note key={p.id}>{p.data.title}: {p.data.lastError}</Note>
				))}
				<div>
					<ActionButton id="check_ranks" busy={busy} run={run} primary>Collect and queue checks now</ActionButton>
				</div>
				<Note>One billed Standard queue request per keyword per day, top 50 results. Positive change means the post moved up.</Note>
			</Card>
			<Card title="Published posts">
				<DataTable
					empty="Posts appear here after you publish, or after the audit."
					columns={["Post", "Keyword", "Action"]}
					rows={others.map((post) => ({
						key: post.id,
						cells: [post.data.title, keyword(post), <ActionButton id="track" value={post.id} busy={busy} run={run}>Track</ActionButton>],
					}))}
				/>
				<Note>The default keyword is the post's top Search Console query. Any keyword in a table or list can be tracked too.</Note>
			</Card>
		</>
	);
}

function KeywordForm({ post, busy, run, close }: { post: Row<TrackedPost>; busy: string; run: Run; close: () => void }) {
	const [value, setValue] = useState(post.data.keyword);
	const submit = async (event: FormEvent) => {
		event.preventDefault();
		const result = await run("set_keyword", { value: post.id, values: { keyword: value } });
		if (result?.type === "success") close();
	};
	return (
		<form className="flex gap-2" onSubmit={(e) => void submit(e)}>
			<Input aria-label="Keyword" value={value} onChange={(e) => setValue(e.target.value)} />
			<Button type="submit" size="sm" disabled={Boolean(busy)}>Save</Button>
			<Button type="button" size="sm" variant="secondary" onClick={close}>Cancel</Button>
		</form>
	);
}

const STATES: Record<TopicState, string> = { covered: "Covered", weak: "Weak", gap: "Gap" };

const stateBadge = (state: TopicState) => (
	<Badge variant={state === "covered" ? "success" : state === "gap" ? "error" : "secondary"}>{STATES[state]}</Badge>
);

function Topics({ topics, empty, busy, run }: { topics: Views["keywords"]["topics"]; empty: string; busy: string; run: Run }) {
	return (
		<DataTable
			empty={empty}
			columns={["Topic", "Keywords", "Volume", "Difficulty", "Intent", "We rank", "Action"]}
			rows={topics.map((topic) => ({
				key: topic.key,
				cells: [
					<KeywordLabel keyword={topic.name} keywords={topic.keywords} />,
					<details>
						<summary className="cursor-pointer">{topic.keywords.length}</summary>
						<Note>{topic.keywords.map((term, index) => <span key={term}>{index > 0 && ", "}<KeywordLabel keyword={term} /></span>)}</Note>
					</details>,
					number(topic.volume),
					show(topic.difficulty),
					<Badge variant="secondary">{show(topic.intent)}</Badge>,
					<div className="flex flex-col gap-1">
						{stateBadge(topic.state)}
						{topic.position !== null && <Note>{topic.path} at {topic.position.toFixed(1)}</Note>}
					</div>,
					<div className="flex gap-2">
						<Button size="sm" variant="secondary" onClick={() => openWriter({ keyword: topic.name, cluster: topic.keywords })}>Write</Button>
						<KeywordWriterActions keyword={topic.name} cluster={topic.keywords} busy={busy} run={run} />
						<ActionButton id="list_add_topic" value={topic.key} busy={busy} run={run}>Save</ActionButton>
					</div>,
				],
			}))}
		/>
	);
}

const tone = (difficulty: number | null) => (difficulty === null ? "gray" : difficulty < 30 ? "green" : difficulty < 60 ? "orange" : "red");

const VOLUMES = { "0": "Volume", "100": "100+", "1000": "1,000+", "5000": "5,000+" };
const DIFFICULTIES = { all: "Difficulty", "30": "Under 30", "60": "Under 60" };

const isQuestion = (keyword: string) => /^(who|what|when|where|why|how|is|are|can|does|do|should|which)\b/i.test(keyword);

function exportCsv(rows: Keyword[]) {
	const cell = (v: unknown) => `"${String(v ?? "").replaceAll('"', '""')}"`;
	const text = [["Keyword", "Volume", "Difficulty", "CPC", "Intent", "AI Overview"], ...rows.map((r) => [r.keyword, r.volume, r.difficulty, r.cpc, r.intent, r.aiOverview === undefined ? "" : r.aiOverview ? "Yes" : "No"])].map((line) => line.map(cell).join(",")).join("\n");
	const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
	Object.assign(document.createElement("a"), { href: url, download: "keyword-ideas.csv" }).click();
	URL.revokeObjectURL(url);
}

function Research({ data: { research, topics, pillars, targetDomain, locationCode, languageCode, posts }, busy, run, saved = false }: Props & { saved?: boolean }) {
	const clusterColumns = ["Cluster", "Keywords", "Volume", "KD", "Status", ...(saved ? ["Intent"] : [])];
	const questionColumns = ["Question", "Volume", "Difficulty"];
	const competitorColumns = ["#", "Title", ...(saved ? ["Domain"] : [])];
	const ideaColumns = ["Keyword", "Volume", "Difficulty", "CPC", "Intent", "Trend (12M)", "AI Overview", "Topic", "Action"];
	const clusterControls = useTableColumns(clusterColumns);
	const questionControls = useTableColumns(questionColumns);
	const competitorControls = useTableColumns(competitorColumns);
	const ideaControls = useTableColumns(ideaColumns);
	const [query, setQuery] = useState("");
	const [text, setText] = useState("");
	const [intent, setIntent] = useState("all");
	const [difficulty, setDifficulty] = useState("all");
	const [volume, setVolume] = useState("0");
	const [questionsOnly, setQuestionsOnly] = useState(false);
	const [topic, setTopic] = useState("");
	const [open, setOpen] = useState<Keyword | null>(null);
	const submit = (event: FormEvent) => {
		event.preventDefault();
		setTopic("");
		void run("research_run", { values: { query } });
	};
	const ideas = research?.data.keywords ?? [];
	const latest = research ? topics.filter((t) => t.key.startsWith(`${research.id}|`)) : [];
	const chosen = latest.find((t) => t.key === topic);
	const byKeyword = new Map(ideas.map((k) => [k.keyword.toLowerCase(), k]));
	const topicOf = new Map(latest.flatMap((t) => t.keywords.map((k) => [k.toLowerCase(), t.name] as const)));
	const known = ideas.filter((k) => k.volume !== null);
	const totalVolume = known.reduce((sum, k) => sum + (k.volume ?? 0), 0);
	const rated = ideas.filter((k) => k.difficulty !== null);
	const average = rated.length ? Math.round(rated.reduce((sum, k) => sum + (k.difficulty ?? 0), 0) / rated.length) : null;
	const months = ideas.flatMap((k) => k.trend?.map((t) => t.month) ?? []);
	const monthList = [...new Set(months)].sort();
	const volumes = monthList.map((m) => ideas.reduce((sum, k) => sum + (k.trend?.find((t) => t.month === m)?.volume ?? 0), 0));
	const volumeChange = volumes.length > 1 && volumes[0] ? ((volumes.at(-1)! - volumes[0]) / volumes[0]) * 100 : null;
	const low = rated.filter((k) => (k.difficulty ?? 100) < 30).length;
	const shown = ideas.filter(
		(k) =>
			(!text || k.keyword.toLowerCase().includes(text.toLowerCase())) &&
			(intent === "all" || k.intent === intent) &&
			(difficulty === "all" || (k.difficulty !== null && k.difficulty < Number(difficulty))) &&
			(volume === "0" || (k.volume ?? 0) >= Number(volume)) &&
			(!questionsOnly || isQuestion(k.keyword)) &&
			(!chosen || chosen.keywords.includes(k.keyword)),
	);
	const questions = research?.data.questions ?? [];
	const citedDomains = research?.data.aiOverview?.domains;
	const intents = { all: "Intent", ...Object.fromEntries(INTENTS.map((i) => [i, i])) };
	return (
		<>
			{!saved && (
				<form className="flex items-end gap-2" onSubmit={submit}>
					<div className="min-w-0 flex-1">
						<SeedKeywordField pillars={pillars} value={query} onChange={setQuery} />
					</div>
					<Button title={cost.research} type="submit" className="shrink-0" variant="primary" icon={MagnifyingGlassIcon} loading={busy === "research_run:"} disabled={Boolean(busy) || !query.trim()}>
						<CostLabel>Search</CostLabel>
					</Button>
				</form>
			)}
			{(
				<>
					<div className="sa-duo">
						<Kpi fitContent tone="blue" icon={MagnifyingGlassIcon} label="Keyword ideas" value={number(ideas.length)} note={research ? `"${research.data.seed}", ${day(research.data.createdAt)}` : "Search a seed keyword or competitor URL"} />
						<Kpi fitContent tone="purple" icon={StackIcon} label="Total search volume" value={known.length ? compact(totalVolume) : "—"} delta={volumeChange === null ? undefined : <Delta value={volumeChange} />} note="Monthly searches, all ideas, 12 months" chart={volumes.length > 1 ? <Spark values={volumes} color={TONES.purple} name="Searches" /> : undefined} />
						<Kpi fitContent tone="orange" icon={ChartBarIcon} label="Average difficulty" value={average === null ? "—" : <>{average}<span className="sa-muted"> / 100</span></>} />
						<Kpi fitContent tone="green" icon={TargetIcon} label="Low competition keywords" value={number(low)} note="Difficulty under 30" />
					</div>
					<Section icon={CubeIcon} title="Keyword clusters" action={clusterControls.menu}>
						<DataTable
							empty="Topics appear after a search."
							columns={clusterColumns}
							columnControls={clusterControls}
							rows={(saved ? latest : latest.slice(0, 6)).map((cluster) => ({
								key: cluster.key,
								cells: [
									<KeywordLabel keyword={cluster.name} keywords={cluster.keywords}>
										<Button size="sm" variant={topic === cluster.key ? "secondary" : "ghost"} aria-pressed={topic === cluster.key}
											onClick={() => setTopic(topic === cluster.key ? "" : cluster.key)}>
											{cluster.name}
										</Button>
									</KeywordLabel>,
									number(cluster.keywords.length),
									compact(cluster.volume),
									show(cluster.difficulty),
									<Pill tone={cluster.state === "covered" ? "green" : cluster.state === "gap" ? "red" : "orange"}>{STATES[cluster.state]}</Pill>,
									...(saved ? [cluster.intent ?? "—"] : []),
								],
							}))}
						/>
					</Section>
					<Section icon={ChatCircleIcon} tone="purple" title="Questions people ask" action={questionControls.menu}>
						{questions.length ? (
							<DataTable
								empty=""
								columns={questionColumns}
								columnControls={questionControls}
								rows={(saved ? questions : questions.slice(0, 6)).map((q) => {
									const k = byKeyword.get(q.toLowerCase());
									return {
										key: q,
										cells: [
											<KeywordLabel keyword={q}>{k ? <button type="button" className="sa-link" onClick={() => setOpen(k)}>{q}</button> : q}</KeywordLabel>,
											k?.volume == null ? "—" : compact(k.volume),
											k?.difficulty == null ? "—" : <Pill tone={tone(k.difficulty)}>{k.difficulty}</Pill>,
										],
									};
								})}
							/>
						) : (
							<NoData>Questions appear after a search.</NoData>
						)}
					</Section>
					{(research?.data.serp.length ?? 0) > 0 && research && (
						<Section icon={TrophyIcon} tone="orange" title="Top 5 competitors for the seed" action={competitorControls.menu}>
							<DataTable
								empty="No results."
								columns={competitorColumns}
								columnControls={competitorControls}
								rows={research.data.serp.map((r) => ({
									key: r.url,
									cells: [r.rank, <TextLink href={r.url}>{r.title}</TextLink>, ...(saved ? [r.domain] : [])],
								}))}
							/>
						</Section>
					)}
					{saved && citedDomains && (
						<Section icon={SparkleIcon} tone="green" title="AI Overview">
							{citedDomains.length ? (
								<ul className="sa-list">
									{citedDomains.map((domain) => <li key={domain}>{domain}</li>)}
								</ul>
							) : <NoData>No cited domains were recorded.</NoData>}
						</Section>
					)}
					<Section
						icon={ListBulletsIcon}
						title={`Keyword ideas${chosen ? `: ${chosen.name}` : ""} (${number(shown.length)})`}
						action={
							<div className="flex shrink-0 items-center gap-2">
								<Switch size="sm" label="Questions only" controlFirst={false} checked={questionsOnly} onCheckedChange={setQuestionsOnly} />
								<span aria-hidden="true" className="h-4 border-s border-kumo-line" />
								<Button size="sm" variant="secondary" icon={DownloadSimpleIcon} disabled={!shown.length} onClick={() => exportCsv(shown)}>Export</Button>
								{ideaControls.menu}
							</div>
						}
					>
						<div className="sa-toolbar">
							<div className="sa-grow">
								<Input className="w-full" aria-label="Search keywords" placeholder="Search keywords…" value={text} onChange={(e) => setText(e.target.value)} />
							</div>
							<Select aria-label="Intent" value={intent} onValueChange={(v) => setIntent(String(v))} items={intents} />
							<Select aria-label="Difficulty" value={difficulty} onValueChange={(v) => setDifficulty(String(v))} items={DIFFICULTIES} />
							<Select aria-label="Volume" value={volume} onValueChange={(v) => setVolume(String(v))} items={VOLUMES} />
							{chosen && <Button size="sm" variant="secondary" onClick={() => setTopic("")}>Clear topic</Button>}
						</div>
						<SelectTable
							empty={ideas.length ? "No keyword matches these filters." : "Search a seed keyword or a competitor URL to find keyword ideas."}
							columns={ideaColumns}
							columnControls={ideaControls}
							rows={shown.map((k) => ({
								key: k.keyword,
								label: k.keyword,
								sort: [k.keyword, k.volume, k.difficulty, k.cpc, k.intent, k.trend ? k.trend.at(-1)!.volume - k.trend[0]!.volume : null, k.aiOverview === undefined ? null : Number(k.aiOverview), topicOf.get(k.keyword.toLowerCase())],
								cells: [
									<KeywordLabel keyword={k.keyword}><button type="button" className="sa-link" onClick={() => setOpen(k)}>{k.keyword}</button></KeywordLabel>,
									k.volume === null ? "—" : number(k.volume),
									k.difficulty === null ? "—" : <Pill tone={tone(k.difficulty)}>{k.difficulty}</Pill>,
									k.cpc == null ? "—" : `$${k.cpc.toFixed(2)}`,
									k.intent ? <Pill tone="purple">{k.intent}</Pill> : "—",
									k.trend ? (
										<div style={{ width: 96 }}>
											<Spark values={k.trend.map((t) => t.volume)} color={TONES.blue} name="Searches" height={28} />
										</div>
									) : (
										"—"
									),
									k.aiOverview === undefined ? "—" : k.aiOverview ? <Pill tone="green"><CheckCircleIcon size={12} weight="fill" /> Yes</Pill> : <Pill tone="gray"><XCircleIcon size={12} /> No</Pill>,
									topicOf.get(k.keyword.toLowerCase()) ?? "—",
									<KeywordWriterActions keyword={k.keyword} cluster={latest.find((item) => item.name === topicOf.get(k.keyword.toLowerCase()))?.keywords} posts={posts} busy={busy} run={run} />,
								],
							}))}
							actions={(keys) => (
								<>
									<Button
										title={cost.tracking}
										size="sm"
										variant="primary"
										icon={PlusIcon}
										loading={busy === "track_keyword:"}
										disabled={Boolean(busy)}
										onClick={() => void run("track_keyword", { values: { keywords: keys.join("\n") } })}
									>
										<CostLabel>Add {keys.length} to tracked</CostLabel>
									</Button>
									<Button size="sm" variant="secondary" onClick={() => exportCsv(ideas.filter((k) => keys.includes(k.keyword)))}>Export selected</Button>
								</>
							)}
							size={20}
						/>
						<Note>
							Volume, difficulty and intent come from Treg.
							{!saved && ` ${targetDomain || "No public domain"} · location ${locationCode}, ${languageCode}.`}
						</Note>
					</Section>

				</>
			)}
			{open && <IdeaDetail keyword={open} research={research?.data ?? null} topic={topicOf.get(open.keyword.toLowerCase())} busy={busy} run={run} onClose={() => setOpen(null)} fullTrend={saved} />}
		</>
	);
}

function IdeaDetail({ keyword, research, topic, busy, run, onClose, fullTrend }: { keyword: Keyword; research: ResearchData | null; topic?: string; busy: string; run: Run; onClose: () => void; fullTrend: boolean }) {
	const { days } = useDash();
	const start = periodStart(days).slice(0, 7);
	const trend = keyword.trend?.filter((point) => fullTrend || point.month >= start) ?? [];
	const isSeed = research?.seed.toLowerCase() === keyword.keyword.toLowerCase();
	const domains = isSeed ? (research?.aiOverview?.domains ?? []) : [];
	const title = `${keyword.keyword.replace(/\b\w/g, (c) => c.toUpperCase())}: Complete Guide for ${new Date().getFullYear()}`;
	return (
		<Drawer title={keyword.keyword} subtitle="Keyword detail" onClose={onClose}>
			<div className="sa-toolbar">
				{keyword.intent && <Pill tone="purple">{keyword.intent}</Pill>}
				{keyword.aiOverview !== undefined && <Pill tone={keyword.aiOverview ? "green" : "gray"}>AI Overview: {keyword.aiOverview ? "Yes" : "No"}</Pill>}
			</div>
			<Facts
				items={[
					["Volume", keyword.volume === null ? "—" : number(keyword.volume)],
					["Difficulty", keyword.difficulty === null ? "—" : `${keyword.difficulty} / 100`],
					["CPC", keyword.cpc == null ? "—" : `$${keyword.cpc.toFixed(2)}`],
					["Topic", topic ?? "—"],
				]}
			/>
			<Section title="Search volume trend">
				{trend.length ? (
					<Lines x={trend.map((t) => t.month)} height={200} series={[{ name: "Searches", color: TONES.blue, data: trend.map((t) => t.volume), fill: true }]} />
				) : (
					<NoData>{fullTrend ? "No monthly volume data was saved." : "No monthly volume data in this period."}</NoData>
				)}
			</Section>
			<Section icon={SparkleIcon} tone="green" title="AI Overview">
				{keyword.aiOverview === undefined ? (
					<NoData>Not known for this keyword.</NoData>
				) : keyword.aiOverview ? (
					<div className="sa-stack" style={{ gap: 8 }}>
						<Pill tone="green"><CheckCircleIcon size={12} weight="fill" /> Appears in AI Overview</Pill>
						{domains.length > 0 ? (
							<details>
								<summary className="sa-title" style={{ cursor: "pointer" }}>Cited sources ({domains.length})</summary>
								<ul className="sa-list" style={{ marginTop: 8 }}>
									{domains.map((d) => <li key={d}>{d}</li>)}
								</ul>
							</details>
						) : (
							<span className="sa-muted">Cited sources are stored for the searched seed keyword only.</span>
						)}
					</div>
				) : (
					<span className="sa-muted">Google shows no AI Overview for this keyword.</span>
				)}
			</Section>
			<Section icon={SparkleIcon} tone="purple" title="Content suggestion">
				<span className="sa-muted">Create an in-depth guide targeting this keyword.</span>
				<div className="sa-banner" style={{ "--tone": TONES.blue } as React.CSSProperties}>
					<span className="sa-title">{title}</span>
					<Pill tone="blue">Guide</Pill>
				</div>
			</Section>
			<div className="sa-toolbar">
				<Button
					title={cost.tracking}
					variant="primary"
					icon={PlusIcon}
					loading={busy === "track_keyword:"}
					disabled={Boolean(busy)}
					onClick={() => void run("track_keyword", { values: { keyword: keyword.keyword } })}
				>
					<CostLabel>Add to tracked keywords</CostLabel>
				</Button>
				<Button variant="secondary" onClick={() => openWriter({ keyword: keyword.keyword })}>Create content</Button>
				<KeywordWriterActions keyword={keyword.keyword} cluster={research?.clusters?.find((item) => item.keywords.some((term) => term.keyword === keyword.keyword))?.keywords.map((term) => term.keyword)} busy={busy} run={run} />
				<ActionButton
					id="list_add"
					value={keyword.keyword}
					busy={busy}
					run={(id) => run(id, { value: keyword.keyword, values: { list: "Saved", keyword: keyword.keyword, volume: keyword.volume, difficulty: keyword.difficulty, intent: keyword.intent } })}
				>
					Save to list
				</ActionButton>
			</div>
		</Drawer>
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

