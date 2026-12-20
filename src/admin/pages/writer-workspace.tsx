import { Badge, Banner, InputArea, LinkButton } from "@cloudflare/kumo";
import { CaretRightIcon, CheckIcon, FileTextIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { ARTICLE_FORMATS } from "../../lib/writing-formats";
import { contentHref } from "../api";
import { ActionButton, Card, Note, TextLink } from "../ui";
import { WRITER_LAYOUT } from "./writer-layout";
import { refreshHref, writerStage, writerStatus } from "./writer-utils";
import type { WriterWorkspaceProps } from "./writer-types";

export function WriterWorkspace({ data, busy, run, jobId }: WriterWorkspaceProps) {
	const [intent, setIntent] = useState<Record<string, string>>({});
	const waiting = data.waiting.find(({ id }) => id === jobId);
	const row = data.jobs.find(({ id }) => id === (data.started?.jobId || jobId));
	const job = row?.data;
	const refresh = job && refreshHref(job);
	const brief = job?.brief;
	const stage = job ? writerStage(job) : 0;
	return (
		<section className="sa-stack" aria-label="Writing process">
			<style>{WRITER_LAYOUT}</style>
			<Card>
				{waiting ? <>
					<div className="flex items-center gap-2"><h2 className="text-base font-semibold">Queued topic</h2><Badge variant="secondary">Queued</Badge></div>
					<h3 className="writer-wrap text-xl font-semibold">{waiting.keyword}</h3>
					<Note>{waiting.cluster.join(", ") || "Waiting for the next scheduled slot."}</Note>
					<div className="flex justify-end border-t border-kumo-line pt-3">
						<ActionButton id="queue_run" value={waiting.id} busy={busy} run={run} primary>Start now</ActionButton>
					</div>
				</> : job && row ? <>
					<div className="flex flex-wrap items-center justify-between gap-2">
						<div className="flex flex-wrap items-center gap-2">
							<h2 className="text-base font-semibold">{job.kind === "draft" ? "Article brief" : "Article refresh"}</h2>
						{job.kind === "draft" && <Badge variant="secondary">{ARTICLE_FORMATS[job.format ?? "article"]}</Badge>}
						</div>
						<Badge variant={job.status === "failed" ? "error" : job.status === "done" || job.status === "brief_ready" ? "success" : "secondary"}>{writerStatus(job)}</Badge>
					</div>
					{job.draft && job.imagePrompts && <Note>Open the draft and use Draft images in the SEO Autopilot editor panel to find and replace image placeholders.</Note>}
					<h3 className="writer-wrap text-xl font-semibold tracking-tight">{brief?.title ?? job.keyword}</h3>
					<ol aria-label="Writing progress" className="writer-steps border-b border-kumo-line pb-4 text-sm">
						{(job.kind === "draft" ? ["Research", "Brief", "Draft", "Review"] : ["Research", "Proposal", "Review"]).map((label, index) => (
							<li key={label} aria-current={index === stage ? "step" : undefined}
								className={index === stage ? "font-semibold text-kumo-link" : index < stage ? "text-kumo-default" : "text-kumo-subtle"}>
								<span className={`writer-marker ${index < stage ? "text-kumo-success" : index === stage ? "bg-kumo-tint" : ""}`} aria-hidden="true">
									{index < stage ? <CheckIcon size={14} weight="bold" /> : index + 1}
								</span>
								{index < stage && <span className="sr-only">Completed: </span>}{label}
							</li>
						))}
					</ol>
					<div aria-live="polite">
						{job.status === "queued" && job.step === "save" && (
							<Note>{writerStatus(job) === "Saving draft"
								? "Writing is complete. The background worker is saving the article to Strapi."
								: "Writing is complete. The draft will be saved when the background worker picks up this step."}</Note>
						)}
						{job.status === "failed" && job.step === "save" && <Note>The generated article is stored with this job. Retry resumes at the save step.</Note>}
						{job.error && <div className="writer-wrap"><Banner variant="error">{job.error}</Banner></div>}
					</div>
					{brief && <>
						<div className="grid gap-2">
							<h4 className="font-semibold">Search intent</h4>
							{job.status === "brief_ready"
								? <InputArea label="Edit search intent" value={intent[row.id] ?? brief.intent} onChange={(event) => setIntent({ ...intent, [row.id]: event.target.value })} />
								: <Note>{brief.intent}</Note>}
						</div>
						{brief.uniqueAngle && <div className="grid gap-2">
							<h4 className="font-semibold">Unique angle</h4>
							<Note>{brief.uniqueAngle}</Note>
						</div>}
						<div key={row.id} className="writer-outline">
							<h4 className="mb-1 font-semibold">Section outline</h4>
							{brief.outline.map(({ heading, points, evidence, keywordHint }, index) => (
								<details key={index} className="rounded-lg border border-kumo-line">
									<summary className="cursor-pointer font-medium">
										<Badge variant="secondary">{index + 1}</Badge>
										<span className="writer-wrap">{heading}</span>
										<CaretRightIcon size={14} aria-hidden="true" />
									</summary>
									<div className="writer-wrap space-y-3 border-t border-kumo-line p-3">
										<ul className="list-inside list-disc space-y-1">{points.map((point, i) => <li key={i}>{point}</li>)}</ul>
										{keywordHint && <Note>{keywordHint}</Note>}
										{evidence?.map((source) => <blockquote key={source.id} className="border-l border-kumo-line pl-3"><p>{source.passage}</p><TextLink href={source.url}>{source.title}</TextLink></blockquote>)}
									</div>
								</details>
							))}
						</div>
					</>}
					{job.sources?.length ? <div className="writer-sources">
						<h4 className="mb-1 font-semibold">Research sources</h4>
						{job.sources.map((source) => (
							<div key={source.url} className="writer-source writer-wrap rounded-lg border border-kumo-line">
								<FileTextIcon size={16} className="shrink-0 text-kumo-subtle" aria-hidden="true" />
								<TextLink href={source.url}>{source.title || source.url}</TextLink>
							</div>
						))}
					</div> : null}
					{(job.status === "brief_ready" || job.status === "failed" || job.draft || (refresh && job.status === "done")) && (
						<div className="flex flex-wrap justify-end gap-2 border-t border-kumo-line pt-3">
							{job.status === "brief_ready" && <ActionButton id="writer_resume" value={row.id} busy={busy} run={(id) => run(id, { value: row.id, values: { intent: intent[row.id] } })} primary>Write draft</ActionButton>}
							{job.draft && <LinkButton variant="primary" href={contentHref(job.draft.collection, job.draft.id)}>Open draft</LinkButton>}
							{refresh && job.status === "done" && <LinkButton variant="primary" href={refresh}>Review changes</LinkButton>}
							{job.status === "failed" && <ActionButton id="retry_job" value={row.id} busy={busy} run={run}>Retry</ActionButton>}
						</div>
					)}
				</> : <Note>{data.started?.error || "This job is no longer in the writing queue."}</Note>}
			</Card>
		</section>
	);
}
