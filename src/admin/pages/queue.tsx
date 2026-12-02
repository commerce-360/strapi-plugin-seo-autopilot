import { Badge, Button, Input, Select } from "@cloudflare/kumo";
import { useState } from "react";
import type { Views } from "../../views";
import { contentHref, useView, type Run } from "../api";
import { ActionButton, Card, DataTable, Note, Page, PageLink, TextLink } from "../ui";
import { number } from "../../lib/format";
import { FORMATS, LENGTHS } from "./writer";

const DAYS = [
	[1, "Mon"],
	[2, "Tue"],
	[3, "Wed"],
	[4, "Thu"],
	[5, "Fri"],
	[6, "Sat"],
	[0, "Sun"],
] as const;

const HOURS = Object.fromEntries(Array.from({ length: 24 }, (_, h) => [String(h), `${String(h).padStart(2, "0")}:00 UTC`]));

/** In the reader's own time zone. */
const when = (time: number | string) =>
	new Date(time).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

type Props = { data: Views["queue"]; busy: string; run: Run };

export function Queue() {
	const { data, error, busy, run } = useView("queue");
	return (
		<Page subtitle="Each slot starts the first item: a new article is saved as a draft, an existing post gets a refresh proposal. Nothing is published for you." data={data} error={error}>
			{(data) => (
				<>
					<Schedule data={data} busy={busy} run={run} />
					<Automation data={data} busy={busy} run={run} />
					<Waiting data={data} busy={busy} run={run} />
					<Posts data={data} busy={busy} run={run} />
					<Started data={data} />
				</>
			)}
		</Page>
	);
}

function Schedule({ data: { queue, slots }, busy, run }: Props) {
	const [days, setDays] = useState(queue.days);
	const [hour, setHour] = useState(String(queue.hour));
	const [format, setFormat] = useState<string>(queue.format);
	const [sections, setSections] = useState(String(queue.sections));
	const toggle = (day: number) => setDays(days.includes(day) ? days.filter((d) => d !== day) : [...days, day]);
	return (
		<Card title="Schedule">
			<div className="flex flex-wrap gap-2" role="group" aria-label="Days">
				{DAYS.map(([day, label]) => (
					<Button key={day} size="sm" variant={days.includes(day) ? "primary" : "secondary"} aria-pressed={days.includes(day)} onClick={() => toggle(day)}>
						{label}
					</Button>
				))}
			</div>
			<div className="grid grid-cols-1 gap-4 md:grid-cols-3">
				<Select label="Time" className="w-full" value={hour} onValueChange={(v) => setHour(String(v))} items={HOURS} />
				<Select label="Format" className="w-full" value={format} onValueChange={(v) => setFormat(String(v))} items={FORMATS} />
				<Select label="Length" className="w-full" value={sections} onValueChange={(v) => setSections(String(v))} items={LENGTHS} />
			</div>
			<div className="flex flex-wrap items-center gap-3">
				<Button
					variant="primary"
					loading={busy === "queue_schedule:"}
					disabled={Boolean(busy)}
					onClick={() => void run("queue_schedule", { values: { days: days.join(","), hour, format, sections } })}
				>
					Save schedule
				</Button>
				{queue.days.length > 0 && (
					<ActionButton id="queue_pause" value={queue.paused ? "off" : "on"} busy={busy} run={run}>
						{queue.paused ? "Resume" : "Pause"}
					</ActionButton>
				)}
			</div>
			<Note>
				{queue.paused
					? "Paused."
					: slots[0]
						? `Next slot: ${when(slots[0])}.`
						: "Choose at least one day to start. Each slot spends DataForSEO and AI credit."}
			</Note>
		</Card>
	);
}

function Waiting({ data: { queue, slots }, busy, run }: Props) {
	return (
		<Card title={`Queued (${queue.items.length})`}>
			<DataTable
				empty="Nothing queued. Tick rows on the Opportunities page and add them."
				columns={["#", "Keyword", "Type", "Expected", "Action"]}
				rows={queue.items.map((item, i) => ({
					key: item.id,
					cells: [
						i + 1,
						<span className="flex flex-col gap-1">
							{item.keyword}
							{item.cluster.length > 0 && <Note>Also: {item.cluster.join(", ")}</Note>}
						</span>,
						item.postKey ? "Refresh" : "New draft",
						!queue.paused && slots[i] ? when(slots[i]!) : "—",
						<div className="flex flex-wrap gap-2">
							<Button size="sm" variant="secondary" aria-label="Move up" disabled={Boolean(busy) || i === 0} onClick={() => void run("queue_move", { value: item.id, values: { by: -1 } })}>
								↑
							</Button>
							<Button size="sm" variant="secondary" aria-label="Move down" disabled={Boolean(busy) || i === queue.items.length - 1} onClick={() => void run("queue_move", { value: item.id, values: { by: 1 } })}>
								↓
							</Button>
							<ActionButton id="queue_run" value={item.id} busy={busy} run={run}>Start now (billed)</ActionButton>
							<ActionButton id="queue_remove" value={item.id} busy={busy} run={run}>Remove</ActionButton>
						</div>,
					],
				}))}
			/>
			<div>
				<PageLink page="opportunities">Add from Opportunities</PageLink>
			</div>
		</Card>
	);
}

function Started({ data: { queue, jobs } }: Pick<Props, "data">) {
	if (!queue.sent.length) return null;
	return (
		<Card title="Recently started">
			<DataTable
				empty="Nothing started yet."
				columns={["Keyword", "Started", "Status", "Result"]}
				rows={queue.sent.map((item) => {
					const job = jobs[item.jobId];
					const status = item.error ? "failed" : (job?.status ?? "removed");
					return {
						key: item.id,
						cells: [
							item.keyword,
							when(item.startedAt),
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

function Automation({ data: { queue, weights }, busy, run }: Props) {
	const [on, setOn] = useState({ autoFill: queue.autoFill, autoPublish: queue.autoPublish, autoRefresh: queue.autoRefresh });
	const [fillBelow, setFillBelow] = useState(String(queue.fillBelow));
	const [holdHours, setHoldHours] = useState(String(queue.holdHours));
	const [maxPerWeek, setMaxPerWeek] = useState(String(queue.maxPerWeek));
	const flip = (key: keyof typeof on) => setOn({ ...on, [key]: !on[key] });
	const learned = Object.entries(weights);
	return (
		<Card title="Automation">
			<div className="flex flex-wrap gap-2" role="group" aria-label="Automation">
				<Button size="sm" variant={on.autoFill ? "primary" : "secondary"} aria-pressed={on.autoFill} onClick={() => flip("autoFill")}>
					Fill the queue
				</Button>
				<Button size="sm" variant={on.autoPublish ? "primary" : "secondary"} aria-pressed={on.autoPublish} onClick={() => flip("autoPublish")}>
					Publish drafts that pass the checks
				</Button>
				<Button size="sm" variant={on.autoRefresh ? "primary" : "secondary"} aria-pressed={on.autoRefresh} onClick={() => flip("autoRefresh")}>
					Refresh posts that earn nothing
				</Button>
			</div>
			<div className="grid grid-cols-1 gap-4 md:grid-cols-3">
				<Input label="Keep at least this many queued" type="number" value={fillBelow} onChange={(e) => setFillBelow(e.target.value)} />
				<Input label="Hold a passing draft for (hours)" type="number" value={holdHours} onChange={(e) => setHoldHours(e.target.value)} />
				<Input label="Publish at most per week" type="number" value={maxPerWeek} onChange={(e) => setMaxPerWeek(e.target.value)} />
			</div>
			<div>
				<Button
					variant="primary"
					loading={busy === "queue_automation:"}
					disabled={Boolean(busy)}
					onClick={() => void run("queue_automation", { values: { ...on, fillBelow, holdHours, maxPerWeek } })}
				>
					Save automation
				</Button>
			</div>
			<Note>
				Fill takes the best opportunities, skipping topics we already cover. Publishing needs a schedule above and a draft with 600 or more words, at least two headings, a title and a 50 to 170 character
				description, working links, no [source needed] marks, no placeholder text and no near copy of a published title; it waits for the hold time and respects the weekly limit. Posts are read at 28 and
				56 days; one that earns under 5 clicks and ranks below 20 gets a refresh, and the proposal's missing sections are added to the live post. Pausing the queue stops all of this.
			</Note>
			{learned.length > 0 && (
				<Note>
					Learned from results (1 = estimates held): {learned.map(([intent, weight]) => `${intent} ${weight}`).join(", ")}.
				</Note>
			)}
		</Card>
	);
}

const STATE = { writing: "secondary", ready: "success", blocked: "error", published: "success", failed: "error" } as const;

function Posts({ data: { posts }, busy, run }: Props) {
	if (!posts.length) return null;
	return (
		<Card title="Drafts and results">
			<DataTable
				empty="Nothing yet."
				columns={["Keyword", "State", "Checks", "Day 28", "Day 56", "Action"]}
				rows={posts.slice(0, 30).map((post) => {
					const result = (day: number) => {
						const check = post.checks.find((c) => c.day === day);
						return check ? `${number(check.clicks)} clicks${check.position ? `, pos ${Math.round(check.position)}` : ""}${check.weak ? " (weak)" : ""}` : "—";
					};
					return {
						key: post.id,
						cells: [
							<span className="flex flex-col gap-1">
								{post.keyword}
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
							post.entryId && post.state !== "published" ? (
								<div className="flex flex-wrap gap-2">
									<TextLink href={contentHref(post.collection, post.entryId)}>Open</TextLink>
									<ActionButton id="autopost_publish" value={post.id} busy={busy} run={run}>Publish now</ActionButton>
								</div>
							) : post.entryId ? (
								<TextLink href={contentHref(post.collection, post.entryId)}>Open</TextLink>
							) : null,
						],
					};
				})}
			/>
		</Card>
	);
}
