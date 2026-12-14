import { Banner, Button, Loader, Select } from "@cloudflare/kumo";
import { ArrowLeftIcon, CheckCircleIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { MAX_COMPETITORS, number, show } from "../../lib/format";
import type { Step, StepId, Views } from "../../views";
import { goTo, useView, type Run } from "../api";
import { CostLabel } from "../billing";
import { KeywordLabel, KeywordStatusProvider } from "../keyword-status";
import { Pill, STYLES } from "../kit";
import { Profile } from "../profile";
import { useTableColumns } from "../table-columns";
import { ActionButton, Card, DataTable, FRAME, Note, ScoreBadge, ScoreKeywords, SelectTable } from "../ui";
import { CompetitorRankAction, SuggestedCompetitors } from "./suggested-competitors";
import { HELP_STYLES, SECRETS_NOTE } from "./help";
import { readiness, Sections } from "./settings";
import { SetupTableInput } from "./setup-table-input";

type Data = Views["setup"];

const LIKELIHOOD = "How likely a competitor, out of 100";
const COMPETITOR_COLUMNS = ["Competitor", "Likelihood", "Est. traffic", "Domain rank", "Action"];
const KEYWORD_COLUMNS = ["Suggested keyword", "Relevance", "Type", "Intent", "Volume", "Est. traffic", "Difficulty"];

interface Props {
	data: Data;
	busy: string;
	run: Run;
}

const complete = (step: Step) => step.done || step.skipped;

/**
 * Two columns: the title and the steps on the left, the chosen step on the right with its buttons
 * held at the bottom. A dashed line joins the step circles; narrow screens stack the columns and
 * put the steps in a row without it.
 */
const LAYOUT = `
.seo-setup { display: flex; flex: 1; min-height: 0; flex-direction: column; }
.seo-setup-side { display: flex; flex-shrink: 0; flex-direction: column; }
.seo-setup-title { display: flex; align-items: center; gap: 8px; padding: 20px 16px 0; }
.seo-setup-main { display: flex; flex: 1; min-width: 0; min-height: 0; flex-direction: column; }
.seo-setup-foot { flex-shrink: 0; padding: 12px 24px 16px; }
.seo-setup-buttons { display: flex; max-width: 42rem; align-items: center; justify-content: space-between; gap: 8px; }
.seo-setup-menu { display: flex; flex-shrink: 0; gap: 4px; overflow: auto; padding: 8px 12px; }
.seo-step { position: relative; display: flex; flex-shrink: 0; align-items: center; gap: 12px; height: 52px; padding: 0 12px; white-space: nowrap; }
.seo-step[aria-current="step"] { border-color: transparent; }
.seo-step-mark { display: inline-flex; flex-shrink: 0; align-items: center; justify-content: center; width: 28px; height: 28px; border-radius: 50%; background: var(--color-kumo-tint); font-size: 12px; }
.seo-step-mark[data-done] { background: transparent; }
.seo-setup-content { max-width: 42rem; }
.seo-setup-content .sa-card > .seo-setup-table-header > h2 { flex: 0 0 auto; }
.seo-setup-table-tools { display: flex; min-width: 0; align-items: center; gap: 8px; margin-inline-start: auto; overflow-x: auto; padding: 2px; }
.seo-setup-table-tools > * { flex-shrink: 0; }
.seo-setup-table-tools > :first-child { margin-inline-start: auto; }
.seo-setup-table-input { width: 10rem; }
.seo-setup-keyword-focus { max-width: 10rem; }
@media (min-width: 768px) {
	.seo-setup { flex-direction: row; }
	.seo-setup-side { width: 260px; overflow-y: auto; }
	.seo-setup-menu { flex-direction: column; gap: 0; padding: 16px 12px; }
	.seo-step:not(:last-child)::after { content: ""; position: absolute; top: 40px; bottom: -12px; inset-inline-start: 26px; border-inline-start: 1px dashed var(--color-kumo-line); }
}
`;

/** The top of the left column: leave, then the page name. */
function Title({ busy, exit }: { busy: string; exit: () => void }) {
	return (
		<header className="seo-setup-title">
			<Button
				variant="ghost"
				shape="square"
				icon={ArrowLeftIcon}
				aria-label="Exit to Overview"
				title="Exit to Overview"
				disabled={Boolean(busy)}
				onClick={exit}
			/>
			<h1 className="text-lg font-semibold text-kumo-default">Analyze your site</h1>
		</header>
	);
}

export function Setup() {
	const { data, error, busy, run } = useView("setup");
	// Remembered, so Overview stays reachable before the guide is finished.
	const exit = async () => {
		const result = await run("setup_exit");
		if (result && result.type !== "error") goTo("dashboard");
	};
	return (
		<div className="seo-page">
			<style>{FRAME + STYLES + LAYOUT + HELP_STYLES}</style>
			{data ? (
				<KeywordStatusProvider><Guide data={data} error={error} busy={busy} run={run} exit={() => void exit()} /></KeywordStatusProvider>
			) : (
				<div className="seo-setup">
					<div className="seo-setup-side">
						<Title busy={busy} exit={() => void exit()} />
					</div>
					<div className="seo-scroll">{error ? <Banner variant="error">{error}</Banner> : <Loader aria-label="Loading" />}</div>
				</div>
			)}
		</div>
	);
}

/** The step to open with: the one in the address, else the first unfinished one. A re-run starts over. */
function startAt({ steps, finished }: Data, open: number): StepId {
	const hash = window.location.hash.slice(1);
	const named = steps.findIndex((s) => s.id === (hash === "review" ? "analyze" : hash));
	if (named >= 0 && (finished || named <= open)) return steps[named]!.id;
	return steps[finished ? 0 : open]!.id;
}

function Guide({ data, error, busy, run, exit }: Props & { error: string; exit: () => void }) {
	const { steps, finished } = data;
	const unfinished = steps.findIndex((s) => !complete(s));
	/** Furthest step that can be opened on the first run. */
	const open = unfinished < 0 ? steps.length - 1 : unfinished;
	const [active, setActive] = useState(() => startAt(data, open));
	const index = steps.findIndex((s) => s.id === active);
	const step = steps[index]!;
	const next = steps[index + 1];
	const content = useRef<HTMLDivElement>(null);

	const show = (id: StepId) => {
		setActive(id);
		content.current?.scrollTo({ top: 0 });
	};

	// Keep the analysis results visible until Continue.
	const seen = useRef({ id: active, complete: complete(step) });
	useEffect(() => {
		const before = seen.current;
		seen.current = { id: active, complete: complete(step) };
		if (active !== "analyze" && before.id === active && !before.complete && complete(step) && next) show(next.id);
	});

	const leave = async () => {
		// Picks on the last step count once it is passed.
		if (picked && !step.done) await run("setup_pass", { value: step.id });
		const result = await run("setup_finish");
		if (result?.type === "success") goTo("dashboard");
	};

	/** Continue past a step whose picks the user is happy with, or skip it. */
	const pass = async () => {
		if (complete(step)) {
			if (next) show(next.id);
			return;
		}
		await run("setup_pass", { value: step.id });
	};

	const picked =
		step.id === "competitors" ? data.competitors.competitors.length > 0 : step.id === "track" ? data.tracked.length > 0 : false;

	return (
		<div className="seo-setup">
			<div className="seo-setup-side">
				<Title busy={busy} exit={exit} />
				<nav className="seo-setup-menu" aria-label="Setup steps">
					{steps.map((item, i) => {
						const locked = !finished && i > open;
						return (
							<button
								key={item.id}
								type="button"
								disabled={locked}
								className={`seo-step text-start text-sm ${locked ? "text-kumo-subtle" : "cursor-pointer text-kumo-default"} ${item.id === active ? "font-medium" : ""}`}
								aria-current={item.id === active ? "step" : undefined}
								onClick={() => show(item.id)}
							>
								<span className="seo-step-mark" data-done={item.done || undefined}>
									{item.done ? <CheckCircleIcon size={28} weight="fill" className="text-kumo-success" aria-label="Done" /> : i + 1}
								</span>
								<span>{item.label}</span>
								{item.skipped && <span className="ms-auto text-xs text-kumo-subtle">Skipped</span>}
							</button>
						);
					})}
				</nav>
			</div>
			<div className="seo-setup-main">
				<div className="seo-scroll" ref={content}>
					<div className="seo-setup-content sa-stack">
						{error && <Banner variant="error">{error}</Banner>}
						<Content id={active} data={data} busy={busy} run={run} />
					</div>
				</div>
				<footer className="seo-setup-foot">
					<div className="seo-setup-buttons">
						<div>
							{index > 0 && (
								<Button variant="secondary" onClick={() => show(steps[index - 1]!.id)}>Back</Button>
							)}
						</div>
						<div>
							{next ? (
								complete(step) || picked ? (
									<Button variant="primary" disabled={Boolean(busy)} onClick={() => void pass()}>Continue</Button>
								) : (
									step.optional && (
										<Button variant="secondary" disabled={Boolean(busy)} onClick={() => void pass()}>Skip</Button>
									)
								)
							) : (
								<Button variant={step.done || picked ? "primary" : "secondary"} disabled={Boolean(busy)} onClick={() => void leave()}>
									Finish
								</Button>
							)}
						</div>
					</div>
				</footer>
			</div>
		</div>
	);
}

function Content({ id, ...props }: Props & { id: StepId }) {
	const { data, busy, run } = props;
	if (id === "connect" || id === "google") {
		const shared = { data: data.settings, ready: readiness(data.settings), busy, run };
		return (
			<>
				{id === "google" ? <Sections {...shared} active="Google" /> : (
					<>
						<Sections {...shared} active="Treg" />
						<Sections {...shared} active="AI Provider" />
					</>
				)}
				<Note>{SECRETS_NOTE}</Note>
			</>
		);
	}
	if (id === "analyze") return <Profile profile={data.profile} inSetup busy={busy} run={run} />;
	if (id === "competitors") return <Competitors {...props} />;
	return <Keywords {...props} />;
}

function Competitors({ data: { competitors }, busy, run }: Props) {
	const [domain, setDomain] = useState("");
	const columnControls = useTableColumns(COMPETITOR_COLUMNS, { narrow: true });
	const { competitors: added, ranks, scores } = competitors;
	const full = added.length >= MAX_COMPETITORS;
	const add = async (event: FormEvent) => {
		event.preventDefault();
		const result = await run("competitor_add", { values: { domain } });
		if (result?.domain) setDomain("");
	};
	return (
		<Card>
			<header className="seo-setup-table-header">
				<h2>Competitors</h2>
				<div className="seo-setup-table-tools">
					{full ? <CompetitorRankAction busy={busy} run={run} /> : (
						<SetupTableInput label="Competitor domain" action="Add competitor" placeholder="example.com"
							value={domain} onChange={setDomain} onSubmit={(event) => void add(event)}
							busy={Boolean(busy)} loading={busy === "competitor_add:"} />
					)}
					{added.length > 0 && columnControls.menu}
				</div>
			</header>
			<DataTable
				empty="None added yet."
				columns={COMPETITOR_COLUMNS}
				columnControls={columnControls}
				rows={added.map((c) => ({
					key: c.domain,
					cells: [
						c.domain,
						<ScoreBadge score={scores[c.domain]} title={LIKELIHOOD} />,
						c.history.length ? <Pill tone="blue">{number(c.history.at(-1)!.traffic)}</Pill> : "—",
						ranks[c.domain] == null ? "—" : <Pill tone="purple">{show(ranks[c.domain])}</Pill>,
						<ActionButton id="competitor_remove" value={c.domain} busy={busy} run={run}>Remove</ActionButton>,
					],
				}))}
			/>
			{!full && (
				<SuggestedCompetitors data={competitors} busy={busy} run={run} inSetup />
			)}
			<Note>
				Pick up to {MAX_COMPETITORS} sites to compare against. Likelihood runs from 0 (unlikely) to 100 (close competitor),
				judged by AI. Adding a domain fetches traffic history, keyword overlap, and keyword gaps before scoring. Domain rank uses Treg’s backlink score out of 100.
			</Note>
		</Card>
	);
}

function Keywords({ data: { suggestions, tracked }, busy, run }: Props) {
	const [keyword, setKeyword] = useState("");
	const [focus, setFocus] = useState("all");
	const columnControls = useTableColumns(KEYWORD_COLUMNS, { narrow: true });
	const add = async (event: FormEvent) => {
		event.preventDefault();
		const result = await run("track_keyword", { values: { keyword } });
		if (result?.type === "success") setKeyword("");
	};
	const active = new Set(tracked);
	const visible = suggestions.filter((item) => {
		if (active.has(item.keyword)) return false;
		if (focus === "branded") return item.from === "Brand";
		if (focus === "nonbranded") return item.from !== "Brand";
		if (focus === "conversion") return item.from !== "Brand" && (item.intent === "commercial" || item.intent === "transactional");
		return true;
	});
	const trackAll = async (keywords: string[], clear: () => void) => {
		const result = await run("track_keyword", { value: "selected", values: { keywords: keywords.join("\n") } });
		if (result && result.type !== "error") clear();
	};
	return (
		<Card>
			<header className="seo-setup-table-header">
				<h2>Suggested keywords</h2>
				<div className="seo-setup-table-tools">
					<SetupTableInput label="Keyword" action="Track keyword" placeholder="Add keyword"
						value={keyword} onChange={setKeyword} onSubmit={(event) => void add(event)}
						busy={Boolean(busy)} loading={busy === "track_keyword:"} />
					<Select size="sm" className="seo-setup-keyword-focus" aria-label="Keyword focus" value={focus} onValueChange={(value) => setFocus(String(value))} items={{
						all: "All suggestions",
						conversion: "Non-branded commercial or transactional",
						nonbranded: "All non-branded",
						branded: "Branded",
					}} />
					{suggestions.length > 0 && (
						<ActionButton id="setup_keyword_metrics" title="Fetch search intent, monthly search volume, difficulty and estimated site traffic from Treg. Treg bills for this lookup." busy={busy} run={run}>
							<CostLabel>Fetch metrics</CostLabel>
						</ActionButton>
					)}
					<ScoreKeywords compact keywords={suggestions.filter((s) => s.score === null).map((s) => s.keyword)} busy={busy} run={run} />
					{visible.length > 0 && columnControls.menu}
				</div>
			</header>
			<SelectTable
				size={20}
				empty={focus === "all" ? "No suggestions yet. Analyze your site or add your own above." : "No untracked suggestions match this filter."}
				columns={KEYWORD_COLUMNS}
				columnControls={columnControls}
				rows={visible.map((s) => ({
					key: s.keyword,
					cells: [
						<KeywordLabel keyword={s.keyword} />,
						<ScoreBadge score={s.score} title="Relevance to your site, out of 100" />,
						s.from,
						s.intent ? <span className="capitalize">{s.intent}</span> : "—",
						s.volume === null ? "—" : number(s.volume),
						s.traffic === null ? "—" : number(Math.round(s.traffic)),
						s.difficulty == null ? "—" : <Pill tone={s.difficulty < 30 ? "green" : s.difficulty < 60 ? "orange" : "red"}>{s.difficulty}</Pill>,
					],
					sort: [s.keyword, s.score, s.from, s.intent, s.volume, s.traffic, s.difficulty],
				}))}
				actions={(keywords, clear) => (
					<Button
						variant="primary"
						loading={busy === "track_keyword:selected"}
						disabled={Boolean(busy)}
						onClick={() => void trackAll(keywords, clear)}
					>
						Track {keywords.length} keyword{keywords.length === 1 ? "" : "s"}
					</Button>
				)}
			/>
			<Note>
				{tracked.length > 0 && `Tracking ${tracked.length}: ${tracked.join(", ")}. `}
				Use Fetch metrics to look up intent, search volume and difficulty. Treg estimates monthly traffic where it has ranking data for your site.
				Prioritize relevant non-branded buying queries for daily tracking. Track a few brand terms when you want to monitor brand visibility.
			</Note>
		</Card>
	);
}
