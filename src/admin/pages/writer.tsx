import { Badge, Button, Input, InputArea, Select } from "@cloudflare/kumo";
import { useState, type FormEvent } from "react";
import { DEFAULT_SECTIONS, estimateDraft, number } from "../../lib/format";
import type { JobSummary, Views } from "../../views";
import { contentHref, useView, type Run } from "../api";
import { ActionButton, Card, DataTable, Note, Page, Stat, TextLink } from "../ui";

const FORMATS = { article: "Article", "how-to": "How-to guide", comparison: "Comparison", list: "List" };
const LENGTHS = { "4": "Short (~1,000 words)", "6": "Medium (~1,500 words)", "8": "Long (~2,000 words)" };

function progress(job: JobSummary): string {
	if (job.error) return job.error;
	if (job.result) return job.result;
	if (job.step === "write") return `Writing section ${(job.section ?? 0) + 1} of ${job.brief?.outline.length}`;
	return { serp: "Reading search results", pages: "Reading competitor pages", brief: "Writing the brief", save: "Saving draft", analyze: "Analyzing gaps" }[job.step];
}

export function Writer() {
	const { data, error, busy, run } = useView("writer");
	return (
		<Page subtitle="Drafts are saved, never published. Jobs run one step per minute. Check any [source needed] mark before publishing." data={data} error={error}>
			{(data) => (
				<>
					<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
						<Stat
							label="DataForSEO spend this month"
							value={`$${(data.spend.microUsd / 1_000_000).toFixed(2)}`}
							note={data.budgetUsd ? `Cap $${data.budgetUsd}` : "No cap"}
						/>
						<Stat
							label="LLM tokens this month"
							value={number(data.spend.tokens)}
							note={data.budgetTokens ? `Cap ${number(data.budgetTokens)}` : "No cap"}
						/>
					</div>
					<ArticleForm busy={busy} run={run} />
					<Jobs jobs={data.jobs} busy={busy} run={run} />
				</>
			)}
		</Page>
	);
}

function ArticleForm({ busy, run }: { busy: string; run: Run }) {
	const [keyword, setKeyword] = useState("");
	const [format, setFormat] = useState("article");
	const [sections, setSections] = useState(String(DEFAULT_SECTIONS));
	const [notes, setNotes] = useState("");
	const estimate = estimateDraft(Number(sections));
	const submit = async (event: FormEvent) => {
		event.preventDefault();
		const result = await run("writer_start", { values: { keyword, format, sections, notes } });
		if (result?.type === "success") setKeyword("");
	};
	return (
		<Card title="Write an article">
			<form className="flex flex-col gap-4" onSubmit={(e) => void submit(e)}>
				<Input label="Target keyword" value={keyword} onChange={(e) => setKeyword(e.target.value)} />
				<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
					<Select label="Format" className="w-full" value={format} onValueChange={(v) => setFormat(String(v))} items={FORMATS} />
					<Select label="Length" className="w-full" value={sections} onValueChange={(v) => setSections(String(v))} items={LENGTHS} />
				</div>
				<InputArea
					label="Instructions (optional)"
					placeholder="Audience, tone, facts to include"
					value={notes}
					onChange={(e) => setNotes(e.target.value)}
				/>
				<Note>
					Estimated cost: about ${estimate.usd.toFixed(3)} DataForSEO and {number(estimate.tokens)} LLM tokens. Keyword ideas are on Research.
				</Note>
				<div>
					<Button type="submit" variant="primary" loading={busy === "writer_start:"} disabled={Boolean(busy)}>
						Write draft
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
