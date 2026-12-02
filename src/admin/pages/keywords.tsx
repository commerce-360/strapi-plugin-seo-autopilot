import { Badge, Button, Input, Select, Tabs } from "@cloudflare/kumo";
import { useState, type FormEvent } from "react";
import { day, number, show, signed } from "../../lib/format";
import { BAND_LABELS, bandOf, INTENTS, type KeywordRow } from "../../lib/keywords";
import type { TopicState } from "../../services/research";
import type { TrackedPost } from "../../types";
import type { Row, Views } from "../../views";
import { openWriter, useView, type Run } from "../api";
import { BandsChart } from "../charts";
import { ActionButton, Card, DataTable, Note, Page, PagedTable, Source, TaskNote, TextLink, useHashTab, ScoreBadge, ScoreKeywords } from "../ui";

const TABS = [
	{ value: "organic", label: "Organic keywords" },
	{ value: "pages", label: "Top pages" },
	{ value: "structure", label: "Site structure" },
	{ value: "tracked", label: "Tracked" },
	{ value: "lists", label: "Lists" },
	{ value: "research", label: "Research" },
	{ value: "map", label: "Topic map" },
] as const;

interface Props {
	data: Views["keywords"];
	busy: string;
	run: Run;
}

export function Keywords() {
	const { data, error, busy, run } = useView("keywords");
	const [tab, setTab] = useHashTab(TABS);
	return (
		<Page
			subtitle={data && `Keywords refreshed ${data.refreshedAt ? day(data.refreshedAt) : "never"}. Search Console ${data.gsc ? "connected" : "not connected"}.`}
			data={data}
			error={error}
		>
			{(data) => {
				const props = { data, busy, run };
				return (
					<>
						<Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)} tabs={[...TABS]} />
						{tab === "organic" && <Organic {...props} />}
						{tab === "pages" && <TopPages {...props} />}
						{tab === "structure" && <Structure {...props} />}
						{tab === "tracked" && <Tracked {...props} />}
						{tab === "lists" && <Lists {...props} />}
						{tab === "research" && <Research {...props} />}
						{tab === "map" && <TopicMap {...props} />}
					</>
				);
			}}
		</Page>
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
				<Tabs value={shown} onValueChange={setSource} tabs={[{ value: "dfs", label: "DataForSEO" }, { value: "gsc", label: "Search Console" }]} />
			)}
			<BandsChart history={history.filter((r) => r.source === shown)} />
		</Card>
	);
}

function Organic({ data: { rows, scores, history, gsc }, busy, run }: Props) {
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
					<ActionButton id="keywords_refresh" busy={busy} run={run}>Refresh keywords (billed)</ActionButton>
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
								{row.keyword}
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
								{row.position.toFixed(1)} <Source>{row.source === "gsc" ? "GSC" : "DFS"}</Source>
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
							</div>,
						],
					}))}
				/>
				<Note>
					Relevance (0 to 100) is AI-judged; scoring covers up to 100 listed keywords at a time. Position, clicks and URL come from Search Console where it reports the keyword (last 28 days). Volume, difficulty, intent,
					features and estimated traffic come from DataForSEO. A green feature cites us.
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
							{number(page.visits)} <Source>{page.estimated ? "DFS" : "GSC"}</Source>
						</span>,
						number(page.keywords),
						page.topKeyword || "—",
						page.change === null ? "—" : `${page.change > 0 ? "+" : ""}${page.change}%`,
					],
				}))}
			/>
			<Note>Visits are Search Console clicks over 28 days, or DataForSEO's monthly estimate where Search Console has no data.</Note>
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
						<ActionButton id="list_track" value={list.id} busy={busy} run={run}>Track all (billed daily)</ActionButton>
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
			<Button size="sm" variant="secondary" onClick={() => setEditing(post.id)}>{post.data.keyword || "Set keyword"}</Button>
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
							post.data.entryId ? keyword(post) : post.data.keyword,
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
					<div className="flex gap-2">
						<Button size="sm" variant="secondary" onClick={() => openWriter({ keyword: topic.name, cluster: topic.keywords })}>Write</Button>
						<ActionButton id="list_add_topic" value={topic.key} busy={busy} run={run}>Save</ActionButton>
					</div>,
				],
			}))}
		/>
	);
}

function Research({ data: { research, topics, pillars, targetDomain, locationCode, languageCode }, busy, run }: Props) {
	const [query, setQuery] = useState("");
	const submit = (event: FormEvent) => {
		event.preventDefault();
		void run("research_run", { values: { query } });
	};
	const latest = research ? topics.filter((t) => t.key.startsWith(`${research.id}|`)) : [];
	return (
		<Card title="Keyword research">
			{pillars.length > 0 && (
				<div className="flex flex-wrap items-center gap-2">
					<span className="text-sm text-kumo-subtle">Start from a topic pillar</span>
					{pillars.map((pillar) => (
						<Button key={pillar} size="sm" variant="secondary" onClick={() => setQuery(pillar.toLowerCase())}>{pillar}</Button>
					))}
				</div>
			)}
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
			<Note>{targetDomain || "no public domain"} · location {locationCode}, {languageCode}</Note>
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

