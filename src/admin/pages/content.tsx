import { cost, CostLabel } from "../billing";
import { KeywordLabel } from "../keyword-status";
import { Banner, Button, DropdownMenu, InputGroup, Select, Tabs } from "@cloudflare/kumo";
import { CheckCircleIcon, LightbulbIcon, SparkleIcon, XCircleIcon } from "@phosphor-icons/react";
import { useMemo, useState } from "react";
import { compact, day, ISSUE_LABELS, number } from "../../lib/format";
import type { ContentRow, Views } from "../../views";
import { contentHref, openWriter, useView, type Run } from "../api";
import { Donut } from "../charts";
import { Drawer, Facts, NoData, Pill, Section, TONES, type Tone } from "../kit";
import { queueItems } from "../opportunity-queue";
import { useTableColumns } from "../table-columns";
import { ActionButton, Card, Count, DataTable, Note, Page, PageLink, SelectTable, useHashTab } from "../ui";
import { DraftActions, WriterQueueActions } from "./content-inventory-actions";
import { useContentQueues } from "./content-queue-state";
import { PageShortcut } from "../navigation";
import type { ContentInventoryProps } from "./content-types";
import { DRAFT_COLUMNS, DRAFTS_ROW_LIMIT, Drafts, RecentlyStarted } from "./queue";
import { WRITING_QUEUE_COLUMNS, WriterQueue } from "./writer-queue";

type Data = Views["content"];

const OPPORTUNITY_COLUMNS = ["Term", "Searches", "Difficulty", "Clicks", "Impact"];
const GUIDELINE_COLUMNS = ["Guideline", "Action"];
const INVENTORY_COLUMNS = ["Title", "URL", "Type", "SEO score", "AEO score", "Organic clicks", "Last updated", "Status"];
const INVENTORY_TABS = [
	{ value: "writing", label: "Writing queue" },
	{ value: "drafts", label: "Drafts" },
	{ value: "pages", label: "Pages" },
] as const;

export function Content() {
	const { data, error, busy, run, reload } = useView("content");
	const queues = useContentQueues(reload);
	const guidelineColumns = useTableColumns(GUIDELINE_COLUMNS);
	const pending = busy || queues.busy;
	return (
		<Page
			range={false}
			data={data}
			error={error}
		>
			{(data) => (
				<>
					<Body data={data} busy={pending} run={run} queues={queues} />
					{queues.queueError && <Banner variant="error">Content queue: {queues.queueError}</Banner>}
					{queues.queue && <RecentlyStarted data={queues.queue} />}
					<Card title={`Learned content guidelines (${data.guidelines.length})`} action={guidelineColumns.menu}>
						<DataTable
							empty="None yet."
							columns={GUIDELINE_COLUMNS}
							columnControls={guidelineColumns}
							rows={data.guidelines.map(({ id, data: guideline }) => ({
								key: id,
								cells: [guideline.text, <ActionButton id="delete_guideline" value={id} busy={pending} run={run}>Remove</ActionButton>],
							}))}
						/>
						<Note>Added by refresh audits and used in later drafts. Remove any that look wrong.</Note>
					</Card>
				</>
			)}
		</Page>
	);
}

/** The mean of the scores a page has: SEO only after the audit, AEO always. */
const overall = (row: ContentRow) => Math.round(row.seoScore === null ? row.aeoScore : (row.seoScore + row.aeoScore) / 2);
const GOOD = 75;

const scoreTone = (score: number) => (score >= GOOD ? "green" : score >= 50 ? "orange" : "red");

function Score({ value, tone }: { value: number | null; tone?: Tone }) {
	if (value === null) return <span className="sa-muted">—</span>;
	return <Pill tone={tone ?? scoreTone(value)}>{value}</Pill>;
}

function Body({ data, busy, run, queues }: Omit<ContentInventoryProps, "onOpen">) {
	const [open, setOpen] = useState<ContentRow | null>(null);
	const avg = (pick: (r: ContentRow) => number | null) => {
		const values = data.items.map(pick).filter((v): v is number => v !== null);
		return values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null;
	};
	const seo = avg((r) => r.seoScore);
	const aeo = avg((r) => r.aeoScore);
	const all = avg(overall);
	return (
		<>
			<div className="sa-duo">
				<Card>
					<div className="grid flex-1 grid-rows-2 divide-y divide-kumo-line">
						<dl className="m-0 grid grid-cols-2 items-center gap-4 py-4">
							<div>
								<dt className="sa-kpi-label">Pages</dt>
								<dd className="sa-kpi-value m-0"><strong>{data.items.length ? number(data.items.length) : "—"}</strong></dd>
							</div>
							<div>
								<dt className="sa-kpi-label">Opportunities</dt>
								<dd className="sa-kpi-value m-0"><strong>{data.opportunities.length ? number(data.opportunities.length) : "—"}</strong></dd>
							</div>
						</dl>
						<dl className="m-0 grid grid-cols-2 items-center gap-4 py-4">
							<div>
								<dt className="sa-kpi-label">Need fix</dt>
								<dd className="sa-kpi-value m-0"><strong>{data.auditedAt || data.updates ? number(data.updates) : "—"}</strong></dd>
							</div>
							<div>
								<dt className="sa-kpi-label">Score</dt>
								<dd className="sa-kpi-value m-0"><strong>{all ?? "—"}</strong></dd>
							</div>
						</dl>
					</div>
				</Card>
				<Breakdown seo={seo} aeo={aeo} all={all} />
			</div>
			<Opportunities data={data} busy={busy} run={queues.run} />
			<Inventory data={data} busy={busy} run={run} onOpen={setOpen} queues={queues} />
			{open && <Detail row={open} busy={busy} run={run} onClose={() => setOpen(null)} />}
		</>
	);
}

const levelOf = (gain: number | null) => (gain === null ? null : gain >= 50 ? "High" : gain >= 10 ? "Medium" : "Low");

function Opportunities({ data: { opportunities }, busy, run }: { data: Data; busy: string; run: Run }) {
	const columnControls = useTableColumns(OPPORTUNITY_COLUMNS);
	return (
		<Section
			icon={LightbulbIcon}
			tone="green"
			title="Content opportunities"
			action={
				<div className="flex shrink-0 items-center gap-2">
					<PageLink page="opportunities">View all →</PageLink>
					{columnControls.menu}
				</div>
			}
		>
			<SelectTable
				size={6}
				empty="No opportunities yet. They come from Search Console, Treg keywords and competitors."
				columns={OPPORTUNITY_COLUMNS}
				columnControls={columnControls}
				rows={opportunities.map(({ key, keywords, subject, metrics: { searches, difficulty }, gain }) => {
					const terms = keywords.length ? keywords.join(", ") : subject;
					const level = levelOf(gain);
					return {
						key,
						label: subject,
						sort: [terms, searches, difficulty, gain, gain],
						cells: [
							<span className="font-medium">{keywords.length ? keywords.map((keyword, index) => (
								<span key={keyword}>{index > 0 && ", "}<KeywordLabel keyword={keyword} /></span>
							)) : subject}</span>,
							searches == null ? "—" : <Count value={searches} />,
							difficulty == null ? "—" : <Pill tone={difficulty < 30 ? "green" : difficulty < 60 ? "orange" : "red"}>{difficulty}</Pill>,
							gain === null ? "—" : <Count value={gain} />,
							level ? <Pill tone={level === "High" ? "orange" : level === "Medium" ? "blue" : "gray"}>{level}</Pill> : "—",
						],
					};
				})}
				actions={(keys, clear) => {
					const items = queueItems(opportunities.filter((o) => keys.includes(o.key)));
					return (
						<>
							{items.length > 0 && (
								<Button
									size="sm"
									variant="primary"
									loading={busy === "queue_add:"}
									disabled={Boolean(busy)}
									onClick={async () => {
										const result = await run("queue_add", { values: { items: JSON.stringify(items) } });
										if (result?.type === "success") clear();
									}}
								>
									Add {number(items.length)} to queue
								</Button>
							)}
							{items.length < keys.length && <Note>{number(keys.length - items.length)} selected row(s) have nothing the Writer can do.</Note>}
						</>
					);
				}}
			/>
		</Section>
	);
}

function Breakdown({ seo, aeo, all }: { seo: number | null; aeo: number | null; all: number | null }) {
	return (
		<Section icon={SparkleIcon} tone="purple" title="Content score breakdown">
			{all === null ? (
				<NoData>No scores yet.</NoData>
			) : (
				<div className="grid grid-cols-2 items-center gap-4">
					<Donut
						center={String(all)}
						sub="Overall"
						height={120}
						parts={[
							{ name: "Score", value: all, color: TONES.green },
							{ name: "Gap", value: 100 - all, color: "#e5e7eb" },
						]}
					/>
					<div className="sa-stack" style={{ gap: 8 }}>
						<Line color={TONES.blue} label="SEO" value={seo} />
						<Line color={TONES.purple} label="AEO" value={aeo} />
					</div>
				</div>
			)}
		</Section>
	);
}

const Line = ({ color, label, value }: { color: string; label: string; value: number | null }) => (
	<div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
		<i style={{ width: 8, height: 8, borderRadius: 99, background: color }} />
		<span style={{ flex: 1 }}>{label}</span>
		<strong>{value === null ? "—" : `${value}%`}</strong>
	</div>
);

function Inventory({ data, busy, run, onOpen, queues }: ContentInventoryProps) {
	const [tab, setTab] = useHashTab(INVENTORY_TABS);
	const [selected, setSelected] = useState<string[]>([]);
	const selection = { keys: selected, onChange: setSelected };
	const [text, setText] = useState("");
	const [type, setType] = useState("all");
	const [status, setStatus] = useState("all");
	const columnControls = useTableColumns(INVENTORY_COLUMNS, {
		defaultHidden: ["Type", "URL"],
		leadingItems: (
			<DropdownMenu.Item disabled={Boolean(busy)} onClick={() => void run("onpage_run")}>
				{busy === "onpage_run:" ? "Running audit…" : data.auditedAt ? "Run audit again" : "Run audit"}
			</DropdownMenu.Item>
		),
	});
	const writingColumns = useTableColumns(WRITING_QUEUE_COLUMNS);
	const draftColumns = useTableColumns(DRAFT_COLUMNS);
	const hasUndatedQueueItems = queues.queue?.queue.items.some((item) => queues.queue?.assignments[item.id] === undefined);
	const types = [...new Set(data.items.map((i) => i.collection))];
	const shown = useMemo(
		() =>
			data.items.filter(
				(i) =>
					(type === "all" || i.collection === type) &&
					(status === "all" || (status === "good") === overall(i) >= GOOD) &&
					(!text || `${i.title} ${i.path}`.toLowerCase().includes(text.toLowerCase())),
			),
		[data.items, text, type, status],
	);
	return (
		<section className="sa-card" aria-label="Content inventory">
			<div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
				<Tabs size="sm" className="w-fit min-w-0" value={tab} onValueChange={(value) => { setTab(value); setSelected([]); }} tabs={[...INVENTORY_TABS]} />
				<div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
					{tab === "pages" && (
						<>
							<InputGroup size="sm" className="w-40 min-w-0">
								<InputGroup.Input aria-label="Search content" placeholder="Search content…" value={text} onChange={(e) => setText(e.target.value)} />
							</InputGroup>
							<Select size="sm" aria-label="Type" value={type} onValueChange={(v) => setType(String(v))} items={{ all: "All types", ...Object.fromEntries(types.map((t) => [t, t])) }} />
							<Select size="sm" aria-label="Status" value={status} onValueChange={(v) => setStatus(String(v))} items={{ all: "All status", good: "Good", improve: "Needs improvement" }} />
							{columnControls.menu}
						</>
					)}
					{tab === "writing" && (
						<>
							{hasUndatedQueueItems && <PageShortcut page="content-schedule">Assign dates</PageShortcut>}
							<WriterQueueActions queue={queues.queue} writer={queues.writer} busy={busy} run={queues.run} selection={selection} />
							{writingColumns.menu}
						</>
					)}
					{tab === "drafts" && (
						<>
							{queues.queue && <DraftActions posts={queues.queue.posts.slice(0, DRAFTS_ROW_LIMIT)} busy={busy} run={queues.run} selection={selection} />}
							{draftColumns.menu}
						</>
					)}
				</div>
			</div>
			<div hidden={tab !== "pages"} className={tab === "pages" ? "sa-stack" : undefined}>
				<SelectTable
					empty={data.items.length ? "No content matches." : "No content read yet. Run the audit; it reads the published entries of the tracked collections."}
					columns={INVENTORY_COLUMNS}
					columnControls={columnControls}
					rows={shown.map((r) => ({
						key: r.postKey,
						label: r.title,
						sort: [r.title, r.path, r.collection, r.seoScore, r.aeoScore, r.clicks, r.updatedAt, overall(r)],
						cells: [
							<button type="button" className="sa-link" onClick={() => onOpen(r)}>{r.title || r.path}</button>,
							<span className="sa-muted">{r.path}</span>,
							r.collection,
							<Score value={r.seoScore} />,
							<Score value={r.aeoScore} tone="purple" />,
							r.clicks === null ? "—" : compact(r.clicks),
							day(r.updatedAt),
							overall(r) >= GOOD ? <Pill tone="green">Good</Pill> : <Pill tone="orange">Needs improvement</Pill>,
						],
					}))}
					actions={(keys) => <Note>{keys.length} selected. Open a page to refresh it with the Writer.</Note>}
					size={20}
				/>
				{data.auditedAt && <Note>Audit run {day(data.auditedAt)}. Scores are fixed rules over your content; nothing here is a model's estimate.</Note>}
			</div>
			{tab === "writing" && (
				<>
					{queues.writerError && <Banner variant="error">{queues.writerError}</Banner>}
					{(queues.queue || queues.writer) && <WriterQueue queue={queues.queue} writer={queues.writer} columnControls={writingColumns} selection={selection} />}
					{!queues.writer && !queues.writerError && <Note>Loading Writer jobs…</Note>}
				</>
			)}
			{tab === "drafts" && (
				queues.queue ? <Drafts data={queues.queue} columnControls={draftColumns} selection={selection} /> :
					queues.queueError ? <Note>Drafts could not be loaded.</Note> : <Note>Loading drafts…</Note>
			)}
		</section>
	);
}

function Detail({ row, busy, run, onClose }: { row: ContentRow; busy: string; run: Run; onClose: () => void }) {
	const failed = row.aeo.filter((c) => !c.ok);
	const outline = row.headings.filter((h) => h.level >= 1 && h.level <= 3);
	return (
		<Drawer title={row.title || row.path} subtitle={row.path} onClose={onClose}>
			<div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
				<a href={contentHref(row.collection, row.id)}><Button size="sm" variant="secondary">Edit entry</Button></a>
				<Button size="sm" variant="secondary" onClick={() => openWriter({ keyword: row.keyword || row.title, refresh: row.postKey })} disabled={!row.keyword && !row.title}>Refresh with Writer</Button>
			</div>
			<Facts items={[["SEO score", row.seoScore ?? "—"], ["AEO score", row.aeoScore], ["Overall", overall(row)], ["Words", number(row.words)]]} />
			<Section title="Content preview">
				<div className="sa-stack" style={{ gap: 6 }}>
					<div className="sa-title">{row.seoTitle || "No title tag"}</div>
					<div className="sa-muted">{row.description || "No meta description"}</div>
					{outline.length > 0 ? (
						<ul style={{ margin: "8px 0 0", paddingLeft: 0, listStyle: "none", fontSize: 13 }}>
							{outline.slice(0, 20).map((h, i) => (
								<li key={i} style={{ paddingLeft: (h.level - 1) * 16 }}>
									<span className="sa-muted">H{h.level}</span> {h.text}
								</li>
							))}
						</ul>
					) : (
						<span className="sa-muted">No headings found.</span>
					)}
				</div>
			</Section>
			<Section title="SEO analysis">
				{row.seoScore === null ? (
					<span className="sa-muted">Run the audit for the SEO score.</span>
				) : row.issues.length ? (
					<ul className="sa-list">
						{row.issues.map((i) => (
							<li key={i.type + i.detail}>
								<Pill tone={i.severity === "error" ? "red" : "orange"}>{i.severity}</Pill>
								<div className="sa-grow">{ISSUE_LABELS[i.type] ?? i.type}{i.detail && <span className="sa-muted"> · {i.detail}</span>}</div>
							</li>
						))}
					</ul>
				) : (
					<span className="sa-muted">No on-page issues found.</span>
				)}
				<Facts items={[["Primary keyword", row.keyword || "—"], ["Internal links out", row.internalLinks], ["Average position", row.position ? row.position.toFixed(1) : "—"]]} />
			</Section>
			<Section icon={SparkleIcon} tone="purple" title="AEO analysis">
				<ul className="sa-list">
					{row.aeo.map((c) => (
						<li key={c.id}>
							{c.ok ? <CheckCircleIcon size={20} weight="fill" color={TONES.green} /> : <XCircleIcon size={20} weight="fill" color={TONES.red} />}
							<div className="sa-grow">
								<div className="sa-title">{c.label}</div>
								{!c.ok && <div className="sa-muted">{c.tip}</div>}
							</div>
						</li>
					))}
				</ul>
			</Section>
			<Section icon={LightbulbIcon} tone="orange" title="Recommendations">
				{failed.length || row.issues.length ? (
					<>
						<ul className="sa-list">
							{failed.map((c) => (
								<li key={c.id}>
									<div className="sa-grow">
										<div className="sa-title">{c.label}</div>
										<div className="sa-muted">Why it matters: answer engines quote pages that state the answer plainly. {c.tip}</div>
									</div>
								</li>
							))}
						</ul>
						<div>
							<Button title={cost.job} size="sm" variant="primary" loading={busy === `audit:${row.postKey}`} disabled={Boolean(busy) || !row.keyword} onClick={() => void run("audit", { value: row.postKey, values: { keyword: row.keyword } })}>
								<CostLabel>Draft suggestions</CostLabel>
							</Button>
						</div>
						{!row.keyword && <span className="sa-muted">Set a keyword for this page first (it has no Search Console query yet).</span>}
					</>
				) : (
					<span className="sa-muted">Nothing to improve by these rules.</span>
				)}
			</Section>
		</Drawer>
	);
}
