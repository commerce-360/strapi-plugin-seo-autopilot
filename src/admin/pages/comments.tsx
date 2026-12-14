import { cost, CostLabel } from "../billing";
import { Button, Input, Select } from "@cloudflare/kumo";
import { ArrowSquareOutIcon, BookmarkSimpleIcon, ChatsIcon, CheckIcon, EyeSlashIcon, LightbulbIcon, QuestionIcon, SmileyIcon, SmileySadIcon, SparkleIcon } from "@phosphor-icons/react";
import { useMemo, useState } from "react";
import { change, periodStart } from "../../lib/dash";
import { compact, number, percent } from "../../lib/format";
import { ago, isComparison, sentimentLabel, topWords } from "../../lib/mention-stats";
import type { MentionKind } from "../../types";
import type { MentionRow, Views } from "../../views";
import { useView, type Run } from "../api";
import { Donut, Stacked } from "../charts";
import { Delta, Drawer, Facts, Highlight, Kpi, NoData, Pill, PlatformIcon, Section, TONES } from "../kit";
import { useDash } from "../range";
import { SENTIMENT_TONE } from "./overview";
import { BarButton, Note, Page, PageLink, Source } from "../ui";

type Data = Views["comments"];

export function Comments() {
	const { data, error, busy, run } = useView("comments");
	return (
		<Page
			range
			data={data}
			error={error}
			actions={
				data?.hasDfs && (
					<BarButton title={cost.mentions} loading={busy === "mentions_refresh:"} disabled={Boolean(busy)} onClick={() => void run("mentions_refresh")}>
						<CostLabel>Refresh</CostLabel>
					</BarButton>
				)
			}
		>
			{(data) => <Body data={data} busy={busy} run={run} />}
		</Page>
	);
}

const KINDS: Record<MentionKind, string> = { review: "Review", question: "Question", recommendation: "Recommendation", discussion: "Discussion" };
const KIND_TONE = { review: "blue", question: "orange", recommendation: "green", discussion: "gray" } as const;

function Body({ data, busy, run }: { data: Data; busy: string; run: Run }) {
	const [open, setOpen] = useState<string>("");
	const { days, compare } = useDash();
	const start = periodStart(days);
	const previousStart = periodStart(2 * days);
	const visible = data.mentions.filter((m) => !m.flags.ignored);
	const all = visible.filter((m) => m.publishedAt >= start);
	const previous = compare ? visible.filter((m) => m.publishedAt >= previousStart && m.publishedAt < start).length : 0;
	if (!data.hasDfs) {
		return (
			<Section icon={ChatsIcon} tone="orange" title="Brand mentions">
				<NoData>
					Mentions come from Treg Content Analysis. Add the connection in <PageLink page="settings">Settings</PageLink>, then add your brand terms.
				</NoData>
			</Section>
		);
	}
	if (!data.terms.length) {
		return (
			<Section icon={ChatsIcon} tone="orange" title="Brand mentions">
				<NoData>
					Add brand and product terms in <PageLink page="settings">Settings</PageLink> or analyze the site in Site profile so mentions can be found.
				</NoData>
			</Section>
		);
	}
	if (!data.mentions.length) {
		return (
			<Section icon={ChatsIcon} tone="orange" title="Brand mentions">
				<NoData>No mentions stored yet for {data.terms.join(", ")}.</NoData>
				<div style={{ textAlign: "center" }}>
					<Button title={cost.mentions} variant="primary" loading={busy === "mentions_refresh:"} disabled={Boolean(busy)} onClick={() => void run("mentions_refresh")}>
						<CostLabel>Find mentions</CostLabel>
					</Button>
				</div>
			</Section>
		);
	}
	const count = (s: MentionRow["sentiment"]) => all.filter((m) => m.sentiment === s).length;
	const questions = all.filter((m) => m.kind === "question" && !m.flags.read).length;
	const share = (n: number) => (all.length ? percent(n / all.length) : "—");
	return (
		<>
			<div className="sa-grid4">
				<Kpi tone="blue" icon={ChatsIcon} label="Total mentions" value={number(all.length)} delta={previous > 0 ? <Delta value={change(all.length, previous)} /> : undefined} note={data.refreshedAt ? `Refreshed ${ago(data.refreshedAt)} · ${data.terms.join(", ")}` : undefined} />
				<Kpi tone="green" icon={SmileyIcon} label="Positive sentiment" value={share(count("positive"))} note={`${count("positive")} mentions`} />
				<Kpi tone="red" icon={SmileySadIcon} label="Negative sentiment" value={share(count("negative"))} note={`${count("negative")} mentions`} />
				<Kpi tone="orange" icon={QuestionIcon} label="Open questions" value={number(questions)} note="Questions not yet marked read" />
			</div>
			<div className="sa-split">
				<Trend mentions={all} />
				<Distribution mentions={all} />
			</div>
			<div className="sa-split">
				<Feed mentions={all} terms={data.terms} onOpen={setOpen} busy={busy} run={run} />
				<Insights mentions={all} terms={data.terms} />
			</div>
			{open && data.mentions.find((m) => m.id === open) && (
				<Detail mention={data.mentions.find((m) => m.id === open)!} all={all} terms={data.terms} hasLlm={data.hasLlm} busy={busy} run={run} onClose={() => setOpen("")} />
			)}
		</>
	);
}

function Trend({ mentions }: { mentions: MentionRow[] }) {
	const { days } = useDash();
	const [show, setShow] = useState("all");
	const dates = Array.from({ length: days }, (_, i) => new Date(Date.now() - (days - 1 - i) * 86_400_000).toISOString().slice(0, 10));
	const per = (sentiment: MentionRow["sentiment"]) => dates.map((d) => mentions.filter((m) => m.sentiment === sentiment && m.publishedAt.slice(0, 10) === d).length);
	const series = [
		{ name: "Positive", color: TONES.green, data: per("positive"), key: "positive" },
		{ name: "Neutral", color: TONES.gray, data: per("neutral"), key: "neutral" },
		{ name: "Negative", color: TONES.red, data: per("negative"), key: "negative" },
	].filter((s) => show === "all" || s.key === show);
	const inRange = series.some((s) => s.data.some(Boolean));
	return (
		<Section
			icon={ChatsIcon}
			tone="orange"
			title="Mentions trend"
			action={<Select aria-label="Sentiment" value={show} onValueChange={(v) => setShow(String(v))} items={{ all: "All mentions", positive: "Positive", neutral: "Neutral", negative: "Negative" }} />}
		>
			{inRange ? (
				<>
					<Stacked x={dates} series={series} />
					<span className="sa-muted"><Source>Treg</Source> Mentions per publish date. Sentiment is Treg's reading of the text.</span>
				</>
			) : (
				<NoData>No mentions were published in the last {days} days. Pick a longer range.</NoData>
			)}
		</Section>
	);
}

function Distribution({ mentions }: { mentions: MentionRow[] }) {
	const parts = (["positive", "neutral", "negative"] as const).map((s) => ({ name: sentimentLabel(s), value: mentions.filter((m) => m.sentiment === s).length, color: TONES[SENTIMENT_TONE[s]] }));
	const total = parts.reduce((a, b) => a + b.value, 0);
	return (
		<Section title="Sentiment distribution">
			<Donut center={compact(total)} sub="mentions" parts={parts} />
			<div className="sa-stack" style={{ gap: 8 }}>
				{parts.map((p) => (
					<div key={p.name} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
						<i style={{ width: 8, height: 8, borderRadius: 99, background: p.color }} />
						<span style={{ flex: 1 }}>{p.name}</span>
						<span className="sa-muted">{p.value}</span>
						<strong>{total ? percent(p.value / total) : "—"}</strong>
					</div>
				))}
			</div>
		</Section>
	);
}

function Feed({ mentions, terms, onOpen, busy, run }: { mentions: MentionRow[]; terms: string[]; onOpen: (id: string) => void; busy: string; run: Run }) {
	const [text, setText] = useState("");
	const [platform, setPlatform] = useState("all");
	const [sentiment, setSentiment] = useState("all");
	const [kind, setKind] = useState("all");
	const [unread, setUnread] = useState(false);
	const [saved, setSaved] = useState(false);
	const [shown, setShown] = useState(10);
	const platforms = [...new Set(mentions.map((m) => m.platform))];
	const list = useMemo(
		() =>
			mentions.filter(
				(m) =>
					(platform === "all" || m.platform === platform) &&
					(sentiment === "all" || m.sentiment === sentiment) &&
					(kind === "all" || m.kind === kind) &&
					(!unread || !m.flags.read) &&
					(!saved || m.flags.saved) &&
					(!text || `${m.snippet} ${m.title} ${m.author}`.toLowerCase().includes(text.toLowerCase())),
			),
		[mentions, text, platform, sentiment, kind, unread, saved],
	);
	const flag = (m: MentionRow, change: Record<string, "1" | "0">) => void run("mention_flag", { value: m.id, values: change });
	return (
		<Section icon={ChatsIcon} tone="orange" title="Mentions feed">
			<div className="sa-toolbar">
				<div className="sa-grow">
					<Input aria-label="Search mentions" placeholder="Search mention text…" value={text} onChange={(e) => setText(e.target.value)} />
				</div>
				<Select aria-label="Platform" value={platform} onValueChange={(v) => setPlatform(String(v))} items={{ all: "All platforms", ...Object.fromEntries(platforms.map((p) => [p, p])) }} />
				<Select aria-label="Sentiment" value={sentiment} onValueChange={(v) => setSentiment(String(v))} items={{ all: "All sentiment", positive: "Positive", neutral: "Neutral", negative: "Negative" }} />
				<Select aria-label="Type" value={kind} onValueChange={(v) => setKind(String(v))} items={{ all: "All types", ...KINDS }} />
				<label className="sa-muted" style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
					<input type="checkbox" checked={unread} onChange={(e) => setUnread(e.target.checked)} /> Unread
				</label>
				<label className="sa-muted" style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
					<input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> Saved
				</label>
			</div>
			{list.length ? (
				<div className="sa-stack">
					{list.slice(0, shown).map((m) => (
						<article key={m.id} className="sa-card" style={{ "--tone": TONES[SENTIMENT_TONE[m.sentiment]], opacity: m.flags.read ? 0.8 : 1 } as React.CSSProperties}>
							<div style={{ display: "flex", alignItems: "center", gap: 10 }}>
								<PlatformIcon platform={m.platform} />
								<div style={{ flex: 1, minWidth: 0 }}>
									<div className="sa-title">{m.author || m.domain}</div>
									<div className="sa-muted">{m.platform} · {m.domain} · {ago(m.publishedAt)}</div>
								</div>
								<Pill tone={SENTIMENT_TONE[m.sentiment]}>{sentimentLabel(m.sentiment)}</Pill>
							</div>
							<button type="button" className="sa-clamp" style={{ border: 0, background: "none", padding: 0, textAlign: "left", cursor: "pointer", font: "inherit" }} onClick={() => onOpen(m.id)}>
								<Highlight text={m.snippet || m.title} terms={terms} />
							</button>
							<div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
								<Pill tone={KIND_TONE[m.kind]}>{KINDS[m.kind]}</Pill>
								{m.rank > 0 && <span className="sa-muted">Page rank {m.rank}</span>}
								<span style={{ flex: 1 }} />
								<a href={m.url} target="_blank" rel="noreferrer"><Button size="sm" variant="ghost" icon={ArrowSquareOutIcon}>Open source</Button></a>
								<Button size="sm" variant={m.flags.saved ? "secondary" : "ghost"} icon={BookmarkSimpleIcon} disabled={Boolean(busy)} onClick={() => flag(m, { saved: m.flags.saved ? "0" : "1" })}>{m.flags.saved ? "Saved" : "Save"}</Button>
								<Button size="sm" variant="ghost" icon={CheckIcon} disabled={Boolean(busy)} onClick={() => flag(m, { read: m.flags.read ? "0" : "1" })}>{m.flags.read ? "Unread" : "Mark read"}</Button>
							</div>
						</article>
					))}
					{list.length > shown && (
						<div>
							<Button size="sm" variant="secondary" onClick={() => setShown(shown + 10)}>Show more</Button>
						</div>
					)}
				</div>
			) : (
				<NoData>No mention matches these filters.</NoData>
			)}
			<Note>{number(list.length)} of {number(mentions.length)} mentions.</Note>
		</Section>
	);
}

function Insights({ mentions, terms }: { mentions: MentionRow[]; terms: string[] }) {
	const texts = mentions.map((m) => `${m.title} ${m.snippet}`);
	const topics = topWords(texts, terms);
	const negative = topWords(mentions.filter((m) => m.sentiment === "negative").map((m) => `${m.title} ${m.snippet}`), terms, 4);
	const questions = mentions.filter((m) => m.kind === "question").slice(0, 3);
	const comparisons = mentions.filter(isComparison).length;
	const week = mentions.filter((m) => Date.now() - Date.parse(m.publishedAt) < 7 * 86_400_000).length;
	return (
		<Section icon={SparkleIcon} tone="purple" title="Insights">
			<ul className="sa-list">
				<li>
					<div className="sa-grow">
						<div className="sa-title">Frequently discussed</div>
						<div className="sa-muted">{topics.length ? topics.map((t) => `${t.word} (${t.count})`).join(", ") : "Not enough repeated words yet."}</div>
					</div>
				</li>
				<li>
					<div className="sa-grow">
						<div className="sa-title">Common questions</div>
						{questions.length ? questions.map((q) => <div key={q.id} className="sa-muted">“{(q.snippet || q.title).slice(0, 90)}…”</div>) : <div className="sa-muted">No questions found.</div>}
					</div>
				</li>
				<li>
					<div className="sa-grow">
						<div className="sa-title">Competitor comparisons</div>
						<div className="sa-muted">{comparisons ? `${comparisons} mention${comparisons === 1 ? "" : "s"} weigh you against another product.` : "None found."}</div>
					</div>
				</li>
				<li>
					<div className="sa-grow">
						<div className="sa-title">Negative feedback</div>
						<div className="sa-muted">{negative.length ? `Repeated words: ${negative.map((t) => t.word).join(", ")}` : "No repeated theme in negative mentions."}</div>
					</div>
				</li>
				<li>
					<div className="sa-grow">
						<div className="sa-title">Last 7 days</div>
						<div className="sa-muted">{week} new mention{week === 1 ? "" : "s"}.</div>
					</div>
				</li>
			</ul>
			<span className="sa-muted"><LightbulbIcon size={14} /> Counted from the stored mentions; no model involved.</span>
		</Section>
	);
}

function Detail({ mention: m, all, terms, hasLlm, busy, run, onClose }: {
	mention: MentionRow;
	all: MentionRow[];
	terms: string[];
	hasLlm: boolean;
	busy: string;
	run: Run;
	onClose: () => void;
}) {
	const [reply, setReply] = useState<{ summary: string; reply: string } | null>(null);
	const related = all.filter((x) => x.id !== m.id && (x.domain === m.domain || x.terms.some((t) => m.terms.includes(t)))).slice(0, 3);
	const draft = async () => {
		const result = await run("mention_reply", { value: m.id });
		if (result?.reply) setReply(result.reply);
	};
	const flag = (change: Record<string, "1" | "0">) => void run("mention_flag", { value: m.id, values: change });
	return (
		<Drawer title={m.title || m.domain} subtitle={`${m.platform} · ${ago(m.publishedAt)}`} onClose={onClose}>
			<p style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>
				<Highlight text={m.snippet || m.title} terms={terms} />
			</p>
			<a href={m.url} target="_blank" rel="noreferrer" className="text-kumo-link" style={{ overflowWrap: "anywhere" }}>{m.url}</a>
			<Facts
				items={[
					["Author", m.author || "—"],
					["Platform", m.platform],
					["Sentiment", `${sentimentLabel(m.sentiment)}${m.confidence ? ` (${Math.round(m.confidence * 100)}%)` : ""}`],
					["Type", KINDS[m.kind]],
					["Brand terms", m.terms.join(", ") || "—"],
					["Page rank", m.rank || "—"],
				]}
			/>
			<Section icon={SparkleIcon} tone="purple" title="Summary and suggested reply">
				{reply ? (
					<div className="sa-stack" style={{ gap: 8 }}>
						<div className="sa-muted">Summary</div>
						<div>{reply.summary}</div>
						<div className="sa-muted">Suggested reply (AI draft, edit before posting)</div>
						<div style={{ whiteSpace: "pre-wrap" }}>{reply.reply}</div>
					</div>
				) : hasLlm ? (
					<div>
						<Button title={cost.ai} size="sm" variant="secondary" loading={busy === `mention_reply:${m.id}`} disabled={Boolean(busy)} onClick={() => void draft()}><CostLabel>Draft summary and reply</CostLabel></Button>
					</div>
				) : (
					<span className="sa-muted">Add an AI key in Settings to draft a reply.</span>
				)}
			</Section>
			{related.length > 0 && (
				<Section title="Related mentions">
					<ul className="sa-list">
						{related.map((r) => (
							<li key={r.id}>
								<PlatformIcon platform={r.platform} />
								<div className="sa-grow">
									<div className="sa-clamp" style={{ WebkitLineClamp: 2 }}>{r.snippet || r.title}</div>
									<div className="sa-muted">{r.domain} · {ago(r.publishedAt)}</div>
								</div>
							</li>
						))}
					</ul>
				</Section>
			)}
			<div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
				<Button size="sm" variant="secondary" icon={CheckIcon} disabled={Boolean(busy)} onClick={() => flag({ read: m.flags.read ? "0" : "1" })}>{m.flags.read ? "Mark unread" : "Mark read"}</Button>
				<Button size="sm" variant="secondary" icon={BookmarkSimpleIcon} disabled={Boolean(busy)} onClick={() => flag({ saved: m.flags.saved ? "0" : "1" })}>{m.flags.saved ? "Unsave" : "Save"}</Button>
				<Button size="sm" variant="secondary" icon={EyeSlashIcon} disabled={Boolean(busy)} onClick={() => { flag({ ignored: "1" }); onClose(); }}>Ignore</Button>
			</div>
		</Drawer>
	);
}
