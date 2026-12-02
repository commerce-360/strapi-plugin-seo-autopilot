import { Badge, Button, Meter, Tabs } from "@cloudflare/kumo";
import { useEffect, useState, type ReactNode } from "react";
import { number, position } from "../../lib/format";
import type { KeywordRow } from "../../lib/keywords";
import { RULES, TABS, topOpportunities, type Tab } from "../../lib/rules";
import type { Rate, Views } from "../../views";
import { goTo, useView, type Run } from "../api";
import { BandsChart, TrafficChart } from "../charts";
import { Profile } from "../profile";
import { ActionButton, Actions, Card, Count, DataTable, Note, Page, PageLink, Source } from "../ui";

interface Props {
	data: Views["overview"];
	busy: string;
	run: Run;
}

export function Overview() {
	const { data, error, busy, run } = useView("overview");
	// First use starts in the setup guide.
	const setUp = data?.setupFinished === false;
	useEffect(() => {
		if (setUp) goTo("setup");
	}, [setUp]);
	return (
		<Page data={setUp ? undefined : data} error={error}>
			{(data) => {
				const props = { data, busy, run };
				return (
					<>
						<Profile profile={data.profile} newPosts={data.newPosts} busy={busy} run={run} />
						<div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
							<Audit {...props} />
							<Keywords {...props} />
							<Intents {...props} />
							<Visibility {...props} />
							<Competitors {...props} />
							{data.backlinks !== undefined && <BacklinkCard {...props} />}
						</div>
						<Positions {...props} />
						<Opportunities {...props} />
						<div>
							<Button variant="secondary" onClick={() => goTo("setup")}>Run setup again</Button>
						</div>
					</>
				);
			}}
		</Page>
	);
}

/** One scorecard: a title with its source, the figures, and a link to the full page. */
function Score({ title, source, page, link, children }: { title: string; source?: string; page: string; link: string; children: ReactNode }) {
	return (
		<Card>
			<div className="flex items-center justify-between gap-2">
				<h2 className="text-base font-medium text-kumo-default">{title}</h2>
				{source && <Source>{source}</Source>}
			</div>
			<div className="flex flex-1 flex-col gap-3">{children}</div>
			<div>
				<PageLink page={page}>{link}</PageLink>
			</div>
		</Card>
	);
}

const Big = ({ value, label }: { value: ReactNode; label: string }) => (
	<div className="flex flex-col">
		<span className="text-2xl font-semibold text-kumo-default">{value}</span>
		<span className="text-xs text-kumo-subtle">{label}</span>
	</div>
);

const Line = ({ label, children }: { label: ReactNode; children: ReactNode }) => (
	<div className="flex justify-between gap-4 text-sm">
		<span className="min-w-0 truncate text-kumo-subtle">{label}</span>
		<span className="shrink-0 font-medium text-kumo-default">{children}</span>
	</div>
);

function Audit({ data: { health, issues }, busy, run }: Props) {
	const levels = ([["onpage", "On-page"], ["crawl", "Crawl"], ["speed", "Speed"]] as const).filter(([level]) => health[level]);
	return (
		<Score title="Site audit" page="audit" link="Fix issues">
			{levels.length ? (
				<>
					{levels.map(([level, label]) => (
						<Meter key={level} label={label} value={health[level]!.score} max={100} customValue={`${health[level]!.score} / 100`} />
					))}
					<div className="flex gap-6">
						<Big value={number(issues.errors)} label="errors" />
						<Big value={number(issues.warnings)} label="warnings" />
					</div>
				</>
			) : (
				<>
					<Note>Not run yet. The on-page check is free.</Note>
					<div>
						<ActionButton id="onpage_run" busy={busy} run={run}>Run audit</ActionButton>
					</div>
				</>
			)}
		</Score>
	);
}

const Movers = ({ title, rows }: { title: string; rows: KeywordRow[] }) =>
	rows.length ? (
		<div className="flex flex-col gap-1">
			<span className="text-xs text-kumo-subtle">{title}</span>
			{rows.map((row) => (
				<Line key={row.keyword} label={row.keyword}>
					<span className={row.change! > 0 ? "text-kumo-success" : "text-kumo-danger"}>
						{row.change! > 0 ? "+" : ""}
						{row.change!.toFixed(1)}
					</span>{" "}
					at {position(row.position)}
				</Line>
			))}
		</div>
	) : null;

function Keywords({ data: { keywords } }: Props) {
	return (
		<Score title="Keywords" source={keywords.source === "gsc" ? "GSC" : keywords.source ? "DFS" : undefined} page="keywords" link="See keywords">
			{keywords.source ? (
				<>
					<div className="flex gap-6">
						<Big value={<Count value={keywords.total} />} label="organic keywords" />
						<Big value={<Count value={keywords.traffic} />} label={keywords.source === "gsc" ? "clicks, 28 days" : "estimated visits a month"} />
					</div>
					<Movers title="Moved up" rows={keywords.up} />
					<Movers title="Moved down" rows={keywords.down} />
				</>
			) : (
				<Note>Connect Search Console and sync, or refresh keywords.</Note>
			)}
		</Score>
	);
}

function Intents({ data: { keywords } }: Props) {
	const known = keywords.intents.some((i) => i.keywords);
	return (
		<Score title="Search intents" source="DFS" page="keywords" link="Filter by intent">
			{known ? (
				<div className="flex flex-col gap-1">
					<Line label="Intent">Keywords · clicks</Line>
					{keywords.intents.map((i) => (
						<Line key={i.intent} label={i.intent}>
							{number(i.keywords)} · {number(i.clicks)}
						</Line>
					))}
				</div>
			) : (
				<Note>Refresh keywords to see what searchers are after.</Note>
			)}
		</Score>
	);
}

const share = (rate: Rate) => (rate.checked ? `${rate.cited} of ${rate.checked}` : "—");

function Visibility({ data: { ai } }: Props) {
	return (
		<Score title="AI visibility" source="DFS" page="visibility" link="See AI answers">
			<Line label="Tracked keywords citing us in AI Overviews">{share(ai.tracked)}</Line>
			<Line label="Buyer questions citing us, Google">{share(ai.google)}</Line>
			<Line label="Buyer questions citing us, ChatGPT">{share(ai.chatgpt)}</Line>
			{ai.domains.length > 0 && (
				<div className="flex flex-col gap-1">
					<span className="text-xs text-kumo-subtle">Most cited domains</span>
					{ai.domains.map((d) => (
						<Line key={d.domain} label={d.domain}>{d.answers}</Line>
					))}
				</div>
			)}
		</Score>
	);
}

function Competitors({ data: { competitors, domain, targetDomain } }: Props) {
	const own = domain?.history.at(-1);
	return (
		<Score title="Competitors" source="DFS" page="competitors" link="Compare">
			{competitors.length ? (
				<>
					<Line label={`${targetDomain} (you)`}>{own ? `${number(own.traffic)} visits` : "—"}</Line>
					{competitors.map((c) => (
						<div key={c.domain} className="flex flex-col">
							<Line label={c.domain}>{c.history.length ? `${number(c.history.at(-1)!.traffic)} visits` : "—"}</Line>
							<span className="text-xs text-kumo-subtle">
								{number(c.commonCount)} shared keywords, {number(c.gapCount)} we miss
							</span>
						</div>
					))}
				</>
			) : (
				<Note>Add up to three competitors to compare.</Note>
			)}
		</Score>
	);
}

function BacklinkCard({ data: { backlinks } }: Props) {
	const latest = backlinks?.monthly.at(-1);
	return (
		<Score title="Backlinks" source="DFS" page="backlinks" link="See backlinks">
			{backlinks?.summary ? (
				<>
					<div className="flex gap-6">
						<Big value={<Count value={backlinks.summary.referringDomains} />} label="referring domains" />
						<Big value={<Count value={backlinks.summary.backlinks} />} label="backlinks" />
					</div>
					{latest && (
						<Line label={`Domains in ${latest.month}`}>
							+{latest.newDomains} / -{latest.lostDomains}
						</Line>
					)}
				</>
			) : (
				<Note>{backlinks ? "The summary is not available on this connection." : "Not fetched yet."}</Note>
			)}
		</Score>
	);
}

function Positions({ data: { keywords, competitors, domain }, busy, run }: Props) {
	const [source, setSource] = useState("");
	const sources = [...new Set(keywords.history.map((r) => r.source))];
	const shown = sources.find((s) => s === source) ?? (sources.includes("gsc") && keywords.history.filter((r) => r.source === "gsc").length > 1 ? "gsc" : sources.includes("dfs") ? "dfs" : "gsc");
	return (
		<>
			<Card title="Keywords by position">
				{sources.length > 1 && (
					<Tabs
						value={shown}
						onValueChange={setSource}
						tabs={[
							{ value: "gsc", label: "Search Console" },
							{ value: "dfs", label: "DataForSEO" },
						]}
					/>
				)}
				<BandsChart history={keywords.history.filter((r) => r.source === shown)} />
				<Note>
					{shown === "gsc"
						? "Our queries, one snapshot per month from the daily sync."
						: "DataForSEO estimate, including past months once keywords are refreshed."}
				</Note>
				{!sources.length && (
					<div>
						<ActionButton id="sync_now" busy={busy} run={run}>Sync Search Console</ActionButton>
					</div>
				)}
			</Card>
			{competitors.length > 0 && (
				<Card title="Estimated traffic against competitors">
					<TrafficChart
						domains={[
							...(domain ? [{ name: "You", history: domain.history }] : []),
							...competitors.map((c) => ({ name: c.domain, history: c.history })),
						]}
					/>
				</Card>
			)}
		</>
	);
}

function Opportunities({ data: { opportunities }, busy, run }: Props) {
	const [tab, setTab] = useState<Tab>("quick");
	const rows = topOpportunities(opportunities, tab);
	return (
		<Card title="Top opportunities">
			<Tabs value={tab} onValueChange={(v) => setTab(v as Tab)} tabs={Object.entries(TABS).map(([value, label]) => ({ value, label }))} />
			<DataTable
				empty="Nothing here yet. Connect Search Console, run the audit, refresh keywords or add a competitor."
				columns={["Why", "What", "Details", "Est. clicks", "Action"]}
				rows={rows.map((row) => ({
					key: row.key,
					cells: [
						<Badge variant={row.rule === "critical" || row.rule === "declining" ? "error" : "secondary"}>{RULES[row.rule].title}</Badge>,
						row.subject,
						row.detail,
						row.gain ? `+${number(row.gain)}` : "—",
						<Actions actions={row.actions} busy={busy} run={run} />,
					],
				}))}
			/>
			<div>
				<PageLink page="opportunities">All opportunities</PageLink>
			</div>
		</Card>
	);
}
