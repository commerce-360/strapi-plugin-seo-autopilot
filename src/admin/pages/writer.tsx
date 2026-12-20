import { cost, CostLabel } from "../billing";
import { Badge, Button, Checkbox, Input, InputArea, Select } from "@cloudflare/kumo";
import { ArrowLeftIcon, PencilSimpleIcon, PlusIcon } from "@phosphor-icons/react";
import { LinkButton } from "@cloudflare/kumo";
import { useEffect, useState, type FormEvent } from "react";
import { DEFAULT_SECTIONS, estimateDraft, number } from "../../lib/format";
import { ARTICLE_FORMATS } from "../../lib/writing-formats";
import type { JobSummary, Views } from "../../views";
import { clearPrefill, contentHref, goTo, pageHref, peekPrefill, useView, type Run } from "../api";
import { visit } from "../navigation";
import { refreshHref, writerJobPage, writerStatus } from "./writer-utils";
import { WriterWorkspace } from "./writer-workspace";
import { ActionButton, Card, DataTable, Note, Page, PageLink, Stat, TextLink } from "../ui";

export const LENGTHS = { "4": "Short (~1,000 words)", "6": "Medium (~1,500 words)", "8": "Long (~2,000 words)" };

function progress(job: JobSummary): string {
	if (job.status === "brief_ready") return "Brief ready for review";
	if (job.error) return job.error;
	if (job.result) return job.result;
	return writerStatus(job);
}

export function WriterJob() {
	return <Writer />;
}

export function Writer() {
	const { data, error, busy, run } = useView("writer", 10_000);
	const jobId = new URLSearchParams(window.location.search).get("job");
	const [form, setForm] = useState<"article" | "refresh" | null>(() => {
		const prefill = peekPrefill();
		return prefill ? (prefill.refresh ? "refresh" : "article") : null;
	});

	return (
		<Page
			data={data}
			error={error}
			actions={jobId ? (
				<LinkButton size="sm" variant="secondary" icon={ArrowLeftIcon} href={pageHref("content#writing")} onClick={visit}>Back to writing queue</LinkButton>
			) : (
				<>
					<Button size="sm" icon={PlusIcon} variant="secondary" aria-expanded={form === "article"} aria-controls="writer-article-form" onClick={() => setForm(form === "article" ? null : "article")}>New article</Button>
					{data?.posts.length ? <Button size="sm" icon={PencilSimpleIcon} variant="secondary" aria-expanded={form === "refresh"} aria-controls="writer-refresh-form" onClick={() => setForm(form === "refresh" ? null : "refresh")}>Edit existing article</Button> : null}
				</>
			)}
		>
			{(data) => jobId ? <WriterWorkspace key={jobId} jobId={jobId} data={data} busy={busy} run={run} /> : (
				<>
					<div id="writer-article-form" hidden={form !== "article"}><ArticleForm busy={busy} run={run} /></div>
					<div id="writer-refresh-form" hidden={form !== "refresh"}><RefreshForm posts={data.posts} busy={busy} run={run} /></div>
					<details className="writer-disclosure rounded-lg border border-kumo-line p-4">
						<summary className="cursor-pointer font-medium">Usage and job history</summary>
						<div className="sa-stack mt-4">
							<Note>Jobs run one step per minute. Check any [source needed] mark before publishing.</Note>
							<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
								<Stat
									label="Treg spend this month"
									value={`$${(data.spend.microUsd / 1_000_000).toFixed(2)}`}
									note={data.budgetUsd ? `Cap $${data.budgetUsd}` : "No cap"}
								/>
								<Stat
									label="LLM tokens this month"
									value={number(data.spend.tokens)}
									note={data.budgetTokens ? `Cap ${number(data.budgetTokens)}` : "No cap"}
								/>
							</div>
							{!data.hasProfile && (
								<Note>
									Drafts do not know your audience and products yet. <PageLink page="setup#analyze">Analyze your site</PageLink>
								</Note>
							)}
							<Jobs jobs={data.jobs} busy={busy} run={run} />
						</div>
					</details>
				</>
			)}
		</Page>
	);
}

function ArticleForm({ busy, run }: { busy: string; run: Run }) {
	// Filled in when the page was opened from a suggestion.
	const [prefill] = useState(() => {
		const next = peekPrefill();
		return next && !next.refresh ? next : null;
	});
	const [keyword, setKeyword] = useState(prefill?.keyword ?? "");
	const [cluster, setCluster] = useState(prefill?.cluster?.slice(0, 12) ?? []);
	useEffect(() => {
		if (prefill) clearPrefill();
	}, [prefill]);
	const [format, setFormat] = useState("article");
	const [sections, setSections] = useState(String(DEFAULT_SECTIONS));
	const [notes, setNotes] = useState("");
	const [holdBrief, setHoldBrief] = useState(false);
	const [imagePrompts, setImagePrompts] = useState(false);
	const estimate = estimateDraft(Number(sections));
	const submit = async (event: FormEvent) => {
		event.preventDefault();
		const result = await run("writer_start", { values: { keyword, format, sections, notes, holdBrief, imagePrompts, cluster: cluster.join("\n") } });
		if (result?.type === "success") {
			if (result.jobId) goTo(writerJobPage(result.jobId));
			setKeyword("");
			setCluster([]);
		}
	};
	return (
		<Card title="Write an article">
			<form className="flex flex-col gap-4" onSubmit={(e) => void submit(e)}>
				<Input label="Target keyword" value={keyword} onChange={(e) => setKeyword(e.target.value)} />
				{cluster.length > 0 && (
					<div className="flex flex-wrap items-center gap-2">
						<Note>
							Also covering {cluster.length} related keyword(s): {cluster.slice(0, 15).join(", ")}
							{cluster.length > 15 && "…"}
						</Note>
						<Button type="button" size="sm" variant="secondary" onClick={() => setCluster([])}>Remove</Button>
					</div>
				)}
				<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
					<Select label="Format" className="w-full" value={format} onValueChange={(v) => setFormat(String(v))} items={ARTICLE_FORMATS} />
					<Select label="Length" className="w-full" value={sections} onValueChange={(v) => setSections(String(v))} items={LENGTHS} />
				</div>
				<InputArea
					label="Instructions (optional)"
					placeholder="Audience, tone, facts to include"
					value={notes}
					onChange={(e) => setNotes(e.target.value)}
				/>
				<label className="flex items-center gap-2"><Checkbox checked={holdBrief} onCheckedChange={(checked) => setHoldBrief(checked === true)} /> Review brief first</label>
				<label className="flex items-center gap-2"><Checkbox checked={imagePrompts} onCheckedChange={(checked) => setImagePrompts(checked === true)} /> Add image placeholders</label>
				<Note>
					Estimated cost: about ${estimate.usd.toFixed(3)} Treg and {number(estimate.tokens)} LLM tokens. Keyword ideas are on <PageLink page="research#research">Keywords</PageLink>.
				</Note>
				<div>
					<Button type="submit" variant="primary" loading={busy === "writer_start:"} disabled={Boolean(busy)}>
						{holdBrief ? "Research topic" : "Write draft"}
					</Button>
				</div>
			</form>
		</Card>
	);
}

function RefreshForm({ posts, busy, run }: { posts: Views["writer"]["posts"]; busy: string; run: Run }) {
	const [prefill] = useState(() => {
		const next = peekPrefill();
		return next?.refresh ? next : null;
	});
	const [post, setPost] = useState(prefill?.refresh ?? "");
	const [keyword, setKeyword] = useState(prefill?.keyword ?? "");
	useEffect(() => {
		if (prefill) clearPrefill();
	}, [prefill]);
	if (!posts.length) return null;
	const choose = (id: string) => {
		setPost(id);
		setKeyword(posts.find((p) => p.id === id)?.keyword ?? "");
	};
	const submit = (event: FormEvent) => {
		event.preventDefault();
		void run("audit", { value: post, values: { keyword } }).then((result) => {
			if (result?.jobId) goTo(writerJobPage(result.jobId));
		});
	};
	return (
		<Card title="Refresh a post">
			<form className="flex flex-col gap-4" onSubmit={submit}>
				<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
					<Select
						label="Post"
						className="w-full"
						value={post}
						onValueChange={(v) => choose(String(v))}
						items={{ "": "Choose a post", ...Object.fromEntries(posts.map((p) => [p.id, p.title])) }}
					/>
					<Input label="Keyword to rank for" value={keyword} onChange={(e) => setKeyword(e.target.value)} />
				</div>
				<Note>Compares the post with the current search results and proposes changes. Open the post to review them.</Note>
				<div>
					<Button title={cost.job} type="submit" variant="primary" loading={busy === `audit:${post}`} disabled={Boolean(busy) || !post || !keyword.trim()}>
						<CostLabel>Queue refresh audit</CostLabel>
					</Button>
				</div>
			</form>
		</Card>
	);
}

function Jobs({ jobs, busy, run }: { jobs: Views["writer"]["jobs"]; busy: string; run: Run }) {
	const brief = jobs.find((j) => j.data.brief)?.data.brief;
	const backlinks = jobs.filter((j) => j.data.draft && j.data.linkFrom?.length).slice(0, 3);
	return (
		<Card title="Jobs">
			<DataTable
				empty="No jobs yet."
				columns={["Keyword", "Type", "Status", "Progress", "Action"]}
				rows={jobs.map(({ id, data }) => ({
					key: id,
					cells: [
						data.keyword,
						data.kind === "draft" ? "Draft" : "Refresh",
						<Badge variant={data.status === "failed" ? "error" : data.status === "done" ? "success" : "secondary"}>{data.status}</Badge>,
						progress(data),
						data.draft ? (
							<TextLink href={contentHref(data.draft.collection, data.draft.id)}>Open draft</TextLink>
						) : data.status === "done" && refreshHref(data) ? (
							<TextLink href={refreshHref(data)!}>Review changes</TextLink>
						) : data.status === "failed" ? (
							<ActionButton id="retry_job" value={id} busy={busy} run={run}>Retry</ActionButton>
						) : data.status === "queued" ? (
							<ActionButton id="cancel_job" value={id} busy={busy} run={run}>Cancel</ActionButton>
						) : null,
					],
				}))}
			/>
			{jobs.some((j) => j.data.status === "queued") && (
				<div>
					<ActionButton id="writer_step" busy={busy} run={run} primary>Run next step now</ActionButton>
				</div>
			)}
			{backlinks.map(({ id, data }) => (
				<details key={id}>
					<summary className="cursor-pointer text-sm font-medium text-kumo-default">
						Older posts that should link to "{data.brief?.title ?? data.keyword}"
					</summary>
					<div className="mt-3 flex flex-col gap-2">
						{data.linkFrom!.map((page) => (
							<Note key={page.url}>
								<TextLink href={page.url}>{page.title}</TextLink>: {page.reason}
							</Note>
						))}
						<Note>Nothing is changed for you. Publish the draft, then add the links.</Note>
					</div>
				</details>
			))}
			{brief && (
				<details>
					<summary className="cursor-pointer text-sm font-medium text-kumo-default">Latest brief: {brief.title}</summary>
					<div className="mt-3 flex flex-col gap-2">
						<Note>{brief.metaDescription}</Note>
						{brief.uniqueAngle && <Note>{brief.uniqueAngle}</Note>}
						{brief.outline.map((o) => (
							<Note key={o.heading}>
								<strong>{o.heading}:</strong> {o.points.join("; ")}
							</Note>
						))}
					</div>
				</details>
			)}
		</Card>
	);
}
