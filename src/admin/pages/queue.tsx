import { Badge, Button, Input, Label, Switch } from "@cloudflare/kumo";
import { useId, useState } from "react";
import { contentHref } from "../api";
import { useTableColumns } from "../table-columns";
import { ActionButton, Card, DataTable, Note, PageLink, SelectTable, TextLink } from "../ui";
import { number } from "../../lib/format";
import type { DraftsTableProps, QueueProps } from "./content-queue-types";
import { ContentSettingsSection } from "./content-settings-section";
import { formatQueueTime } from "./queue-utils";

const STARTED_COLUMNS = ["Keyword", "Started", "Status", "Result"];

export function RecentlyStarted({ data: { queue, jobs } }: Pick<QueueProps, "data">) {
	const columnControls = useTableColumns(STARTED_COLUMNS);
	if (!queue.sent.length) return null;
	return (
		<Card title="Recently started" action={columnControls.menu}>
			<DataTable
				empty="Nothing started yet."
				columns={STARTED_COLUMNS}
				columnControls={columnControls}
				rows={queue.sent.map((item) => {
					const job = jobs[item.jobId];
					const status = item.error ? "failed" : (job?.status ?? "removed");
					return {
						key: item.id,
						cells: [
							item.keyword,
							formatQueueTime(item.startedAt),
							<Badge variant={status === "failed" ? "error" : status === "done" ? "success" : "secondary"}>{status}</Badge>,
							job?.draft ? (
								<TextLink href={contentHref(job.draft.collection, job.draft.id)}>Open draft</TextLink>
							) : (
								item.error || job?.error || job?.result || "—"
							),
						],
					};
				})}
			/>
			<div>
				<PageLink page="writer">Job progress</PageLink>
			</div>
		</Card>
	);
}

const AUTOMATION_SWITCHES = [
	{ key: "autoFill", label: "Auto-fill queue", description: "Add promising topics when the writing queue runs low." },
	{ key: "autoResearch", label: "Research new keywords", description: "When auto-fill needs more topics, research one site-profile seed per day using Treg and your AI budget." },
	{ key: "autoPublish", label: "Auto-publish drafts", description: "Publish drafts after they pass checks and the hold time ends." },
	{ key: "autoRefresh", label: "Auto-refresh posts", description: "Update published posts with few search clicks and low rankings." },
] as const;

export function Automation({ data: { queue, weights }, busy, run }: QueueProps) {
	const switchesId = useId();
	const [on, setOn] = useState({ autoFill: queue.autoFill, autoResearch: queue.autoResearch ?? false, autoPublish: queue.autoPublish, autoRefresh: queue.autoRefresh });
	const [fillBelow, setFillBelow] = useState(String(queue.fillBelow));
	const [holdHours, setHoldHours] = useState(String(queue.holdHours));
	const [maxPerWeek, setMaxPerWeek] = useState(String(queue.maxPerWeek));
	const learned = Object.entries(weights);
	return (
		<ContentSettingsSection bodyClassName="sa-stack px-4 py-4 sm:px-6" actions={
			<Button
				variant="primary"
				loading={busy === "queue_automation:"}
				disabled={Boolean(busy)}
				onClick={() => void run("queue_automation", { values: { ...on, fillBelow, holdHours, maxPerWeek } })}
			>
				Save automation
			</Button>
		}>
			<div className="flex flex-col gap-3" role="group" aria-label="Automation">
				{AUTOMATION_SWITCHES.map(({ key, label, description }) => {
					const switchId = `${switchesId}-${key}`;
					const descriptionId = `${switchId}-description`;
					return (
						<div key={key} className="flex items-center justify-between gap-3">
							<div className="flex min-w-0 flex-col">
								<Label htmlFor={switchId}>{label}</Label>
								<span id={descriptionId} className="sa-muted">{description}</span>
							</div>
							<Switch
								id={switchId}
								size="sm"
								className="shrink-0"
								aria-label={label}
								aria-describedby={descriptionId}
								checked={on[key]}
								onCheckedChange={(checked) => setOn((current) => ({ ...current, [key]: checked }))}
							/>
						</div>
					);
				})}
			</div>
			<div className="sa-stack">
				<Input label="Keep at least this many queued" className="w-full" type="number" value={fillBelow} onChange={(e) => setFillBelow(e.target.value)} />
				<Input label="Hold a passing draft for (hours)" className="w-full" type="number" value={holdHours} onChange={(e) => setHoldHours(e.target.value)} />
				<Input label="Publish at most per week" className="w-full" type="number" value={maxPerWeek} onChange={(e) => setMaxPerWeek(e.target.value)} />
			</div>
			<Note>
				Fill takes the best opportunities, skipping topics we already cover. Publishing needs a schedule and a draft with 600 or more words, at least two headings, a title and a 50 to 170 character
				description, working links, no [source needed] marks, no placeholder text and no near copy of a published title; it waits for the hold time and respects the weekly limit. Posts are read at 28 and
				56 days; one that earns under 5 clicks and ranks below 20 gets a refresh, and the proposal's missing sections are added to the live post. Pausing the queue stops all of this.
			</Note>
			{learned.length > 0 && (
				<Note>
					Learned from results (1 = estimates held): {learned.map(([intent, weight]) => `${intent} ${weight}`).join(", ")}.
				</Note>
			)}
		</ContentSettingsSection>
	);
}

const STATE = { writing: "secondary", ready: "success", blocked: "error", published: "success", failed: "error" } as const;
export const DRAFT_COLUMNS = ["Keyword", "State", "Checks", "Day 28", "Day 56"];
export const DRAFTS_ROW_LIMIT = 30;

export function Drafts({ data: { posts }, columnControls, selection }: DraftsTableProps) {
	return (
		<SelectTable
			empty="No drafts yet."
			columns={DRAFT_COLUMNS}
			columnControls={columnControls}
			selection={selection}
			rows={posts.slice(0, DRAFTS_ROW_LIMIT).map((post) => {
				const result = (day: number) => {
					const check = post.checks.find((c) => c.day === day);
					return check ? `${number(check.clicks)} clicks${check.position ? `, pos ${Math.round(check.position)}` : ""}${check.weak ? " (weak)" : ""}` : "—";
				};
				return {
					key: post.id,
					label: post.keyword,
					cells: [
						<span className="flex flex-col gap-1">
							{post.entryId ? <TextLink href={contentHref(post.collection, post.entryId)}>{post.keyword}</TextLink> : post.keyword}
							{post.gain ? <Note>Estimated +{number(post.gain)} clicks a month</Note> : null}
						</span>,
						<Badge variant={STATE[post.state]}>{post.state}</Badge>,
						post.reasons.length ? (
							<span className="flex flex-col gap-1">
								{post.reasons.map((reason) => (
									<Note key={reason}>{reason}</Note>
								))}
							</span>
						) : post.state === "ready" ? (
							"Passed"
						) : (
							"—"
						),
						result(28),
						result(56),
					],
				};
			})}
		/>
	);
}
