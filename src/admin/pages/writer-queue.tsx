import { Badge } from "@cloudflare/kumo";
import { Note, PageLink, SelectTable } from "../ui";
import type { WriterQueueProps } from "./content-queue-types";
import { expectedQueueTime, formatQueueTime } from "./queue-utils";
import { writerJobPage, writerStatus } from "./writer-utils";

export const WRITING_QUEUE_COLUMNS = ["#", "Article", "Type", "Source", "Status", "Expected"];

export function WriterQueue({ writer, queue, columnControls, selection }: WriterQueueProps) {
	const waiting = queue?.queue.items ?? writer?.waiting ?? [];
	const sentByJob = new Map(queue?.queue.sent.filter((item) => item.jobId).map((item) => [item.jobId, item] as const));
	const queuedDrafts = new Set(queue?.posts.map((post) => post.id));

	const waitingRows = waiting.map((item, index) => {
		return {
			key: `waiting:${item.id}`,
			label: item.keyword,
			cells: [
				index + 1,
				<div className="flex flex-col gap-1">
					<PageLink page={writerJobPage(item.id)}>{item.keyword}</PageLink>
					{item.cluster.length > 0 && <Note>Also: {item.cluster.join(", ")}</Note>}
				</div>,
				item.postKey ? "Refresh" : "New article",
				item.auto ? "Autopilot" : "Content queue",
				<Badge variant="secondary">Queued</Badge>,
				expectedQueueTime(queue, item.id),
			],
		};
	});

	const jobRows = (writer?.jobs ?? []).map(({ id, data: job }) => {
		const sent = sentByJob.get(id);
		const variant = job.status === "failed" ? "error" :
			job.status === "done" || job.status === "brief_ready" ? "success" : "secondary";
		const title = job.brief?.title ?? job.keyword;
		return {
			key: `job:${id}`,
			label: title,
			cells: [
				"—",
				<PageLink page={writerJobPage(id)}>{title}</PageLink>,
				job.kind === "draft" ? "New article" : "Refresh",
				sent ? (sent.auto ? "Autopilot" : "Content queue") : (queuedDrafts.has(id) ? "Content queue" : queue ? "Writer" : "—"),
				<div className="flex flex-col items-start gap-1">
					<Badge variant={variant}>{writerStatus(job)}</Badge>
					{sent && <Note>Started {formatQueueTime(sent.startedAt)}</Note>}
				</div>,
				"—",
			],
		};
	});

	return (
		<SelectTable
			columns={WRITING_QUEUE_COLUMNS}
			columnControls={columnControls}
			selection={selection}
			rows={[...waitingRows, ...jobRows]}
			empty="Choose a keyword to start a draft, or add a topic from Content opportunities."
		/>
	);
}
