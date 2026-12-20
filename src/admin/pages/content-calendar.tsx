import { Badge, Button } from "@cloudflare/kumo";
import { ArticleIcon, PushPinIcon, PushPinSlashIcon } from "@phosphor-icons/react";
import { useId, useState } from "react";
import { queueSchedule, queueTimeZone, slotsForDay } from "../../lib/queue-schedule";
import { Note } from "../ui";
import { CalendarDnd, CalendarDropZone } from "./content-calendar-dnd";
import { CalendarItem, CalendarOverflow, PublishedCalendarItem } from "./content-calendar-posts";
import { useQueueDrawer } from "./content-calendar-queue-state";
import type { CalendarDragSource, CalendarDropTarget, CalendarProps } from "./content-calendar-types";
import { calendarWeeks, clockLabel, closestCalendarSlot, dayLabel, monthLabel, monthStart, publishedByDay, scheduledUpdatesByDay, utcDay } from "./content-calendar-utils";

const CALENDAR_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const VISIBLE_POSTS = 1;
const LAYOUT = `
.seo-calendar-layout {
	--queue-toggle-size: 1.625rem;
	--queue-drawer-width: min(17rem, 75vw);
	--queue-drawer-duration: 200ms;
	display: grid;
	grid-template-columns: minmax(0, 1fr) var(--queue-toggle-size);
	gap: 8px;
	margin-inline-end: -24px;
	transition: grid-template-columns var(--queue-drawer-duration) ease;
}
.seo-calendar-layout[data-queue-mode="docked"] { grid-template-columns: minmax(0, 1fr) var(--queue-drawer-width); }
.seo-calendar-grid { min-width: 43rem; }
.seo-calendar-grid td { border-block-start: 1px solid var(--color-kumo-line); }
.seo-calendar-grid td + td { border-inline-start: 1px solid var(--color-kumo-line); }
.seo-calendar-day { display: flex; min-height: 6rem; flex-direction: column; }
.seo-calendar-slot-time {
	border: 1px dashed var(--color-kumo-line);
	border-radius: var(--radius-md, 0.375rem);
	color: var(--text-color-kumo-subtle);
	font-size: var(--text-xs, 0.75rem);
}
.seo-calendar-drawer-rail { position: sticky; top: 0; z-index: 2; align-self: start; display: flex; justify-content: flex-end; }
.seo-calendar-drawer-rail .seo-calendar-drawer-toggle {
	position: relative;
	z-index: 1;
	width: var(--queue-toggle-size);
	height: var(--queue-toggle-size);
	border-top-right-radius: 0;
	border-bottom-right-radius: 0;
}
.seo-calendar-drawer-viewport {
	position: absolute;
	top: 0;
	right: 0;
	width: var(--queue-drawer-width);
	overflow: hidden;
	overflow: clip;
	pointer-events: none;
	transition: width var(--queue-drawer-duration) ease;
}
.seo-calendar-drawer {
	display: flex;
	flex-direction: column;
	max-height: calc(100dvh - 9rem);
	border: 1px solid var(--color-kumo-line);
	border-right: 0;
	border-top-left-radius: var(--radius-lg, 0.5rem);
	border-bottom-left-radius: var(--radius-lg, 0.5rem);
	transform: translateX(100%);
	visibility: hidden;
	transition: transform var(--queue-drawer-duration) ease, visibility 0s linear var(--queue-drawer-duration);
}
.seo-calendar-drawer[data-open] {
	transform: translateX(0);
	visibility: visible;
	transition-delay: 0s;
	pointer-events: auto;
}
.seo-calendar-drawer-header { display: flex; min-height: var(--queue-toggle-size); flex-shrink: 0; align-items: center; justify-content: space-between; padding-block-start: 4px; padding-inline-end: var(--queue-toggle-size); }
.seo-calendar-queue { min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
@media (max-width: 63.99rem) {
	.seo-calendar-layout[data-queue-mode="docked"] { --queue-drawer-width: min(17rem, 45vw); }
}
@media (prefers-reduced-motion: reduce) {
	.seo-calendar-layout { --queue-drawer-duration: 0s; }
}
`;

export function ContentCalendar({ data, busy, run, posts, month, view, onSchedulePost, onUnschedulePost }: CalendarProps) {
	const [selected, setSelected] = useState("");
	const drawer = useQueueDrawer();
	const drawerId = useId();
	const now = Date.now();
	const today = utcDay(now);
	const rules = queueSchedule(data.queue);
	const timeZone = queueTimeZone(data.queue);
	const weeks = calendarWeeks(month);
	const items = new Map(data.queue.items.map((item) => [item.id, item] as const));
	const scheduled = new Map(Object.entries(data.assignments).filter(([, time]) => time > now).map(([id, time]) => [time, items.get(id)] as const));
	const inQueue = data.queue.items;
	const published = publishedByDay(posts, now);
	const updates = scheduledUpdatesByDay(posts);
	const descriptions = new Map<string,string | undefined>(posts.map((post) => [`${post.collection}:${post.id}`, post.description] as const));
	const active = items.get(selected);
	const activeSlot = active ? data.assignments[active.id] : undefined;

	const canAssignSlot = (time: number) => scheduled.get(time)?.scheduledAt !== time;
	const availableSlots = (day: number) => slotsForDay(rules, day, timeZone).filter((time) => time > now && canAssignSlot(time));

	const assign = async (id: string, time: number | null) => {
		if (busy || !items.has(id)) return;
		const occupant = time === null ? undefined : scheduled.get(time);
		if (occupant && occupant.id !== id && occupant.scheduledAt === time) return;
		const result = await run("queue_assign_slot", { value: id, values: { time } });
		if (result?.type === "success") setSelected("");
	};

	const drop = (source: CalendarDragSource, target: CalendarDropTarget) => {
		if (busy) return;
		if (source.origin === "published") {
			if (target.kind === "slot" && target.time > now) onSchedulePost(source.post, target.time);
			return;
		}
		if (!items.has(source.itemId)) return;
		if (target.kind === "slot") {
			void assign(source.itemId, target.time);
		} else if (target.kind === "day" || target.kind === "overflow") {
			const currentTime = data.assignments[source.itemId];
			if (currentTime !== undefined && utcDay(currentTime) === target.day) return;
			const time = closestCalendarSlot(availableSlots(target.day), currentTime);
			if (time !== undefined) void assign(source.itemId, time);
		} else if (source.origin === "calendar") {
			void assign(source.itemId, null);
		} else if (target.kind === "queue-item" && source.itemId !== target.itemId) {
			void run("queue_move", { value: source.itemId, values: { targetId: target.itemId } });
		}
	};

	const dayEntries = (day: number) => {
		const publishedEntries = (published.get(day) ?? []).map((post) =>
			<PublishedCalendarItem key={`${post.collection}:${post.id}`} post={post} />);
		const updateEntries = (updates.get(day) ?? []).map((post) =>
			<PublishedCalendarItem key={`update:${post.collection}:${post.id}`} post={post} scheduled onRemove={() => onUnschedulePost(post)} />);
		const slots = slotsForDay(rules, day, timeZone).filter((time) => time > now);
		const slotEntries = slots.map((time) => {
				const item = scheduled.get(time);
				const label = clockLabel.format(time);
				const available = canAssignSlot(time);
				return (
					<CalendarDropZone key={time} className="min-w-0 rounded-md" target={{ kind: "slot", time }}
						disabled={Boolean(busy)} publishedOnly={!available}>
						{item ? (
							<CalendarItem item={item} details={{ time, description: descriptions.get(item.postKey), onRemove: () => void assign(item.id, null) }}
								selected={item.id === selected} disabled={Boolean(busy)}
								onSelect={() => active && active.id !== item.id && available ? void assign(active.id, time) : setSelected(item.id === selected ? "" : item.id)} />
						) : (
							<Button size="sm" variant="ghost" className="seo-calendar-slot-time w-full justify-start tabular-nums"
								aria-label={`Schedule ${active?.keyword ?? "item"} for ${dayLabel.format(day)} at ${label} UTC`}
								aria-disabled={!active || Boolean(busy)}
								onClick={() => { if (active) void assign(active.id, time); }}>{label}</Button>
						)}
					</CalendarDropZone>
				);
		});
		const postEntries = [...publishedEntries, ...updateEntries, ...slotEntries.filter((_, index) => scheduled.has(slots[index]!))];
		const overflow = view === "month" ? postEntries.slice(VISIBLE_POSTS) : [];
		return (
			<div className="mt-2 flex min-w-0 flex-1 flex-col gap-1">
				{overflow.length ? (
					<>
						{postEntries.slice(0, VISIBLE_POSTS)}
						{slotEntries.filter((_, index) => !scheduled.has(slots[index]!))}
						<CalendarOverflow day={day} count={overflow.length}>{overflow}</CalendarOverflow>
					</>
				) : <>{publishedEntries}{updateEntries}{slotEntries}</>}
			</div>
		);
	};

	const agenda = weeks.flat().filter((day) => monthStart(day) === month &&
		(published.has(day) || updates.has(day) || slotsForDay(rules, day, timeZone).some((time) => time > now)));

	const calendar = (
		<section className="sa-stack" aria-label="Content schedule">
			<style>{LAYOUT}</style>
			<div className="flex flex-wrap items-center gap-2">
				<Note>Times are in UTC. Slots start writing. {data.queue.autoPublish
					? "Passing drafts publish through Manage → Automation."
					: "Auto-publishing is off."}</Note>
				{data.queue.paused && <Badge variant="secondary">Schedule paused</Badge>}
				{!rules.length && <Note>Add weekly times under Schedule to enable calendar slots.</Note>}
			</div>
			<div className="seo-calendar-layout" data-queue-mode={drawer.mode}>
				<div className="seo-calendar-main min-w-0 overflow-x-auto rounded-lg border border-kumo-line bg-kumo-base">
					{view === "month" ? (
						<table className="seo-calendar-grid w-full table-fixed border-collapse" aria-label={monthLabel.format(month)}>
							<thead><tr>{CALENDAR_WEEKDAYS.map((label) => <th key={label} scope="col" className="px-2 py-2 text-end text-xs font-normal text-kumo-subtle">{label}</th>)}</tr></thead>
							<tbody>{weeks.map((week) => <tr key={week[0]}>{week.map((day) => (
								<td key={day} className={`p-2 align-top ${monthStart(day) === month ? "" : "bg-kumo-elevated"}`}>
								<CalendarDropZone className="seo-calendar-day" target={{ kind: "day", day }}
									disabled={Boolean(busy) || day < today || !availableSlots(day).length}>
										<time dateTime={new Date(day).toISOString().slice(0, 10)} aria-current={day === today ? "date" : undefined}
											className={`ml-auto flex size-6 items-center justify-center rounded-full text-xs ${day === today ? "bg-kumo-tint font-medium text-kumo-link" : "text-kumo-subtle"}`}>
											{new Date(day).getUTCDate()}
										</time>
										{dayEntries(day)}
								</CalendarDropZone>
								</td>
							))}</tr>)}</tbody>
						</table>
					) : (
						<div className="divide-y divide-kumo-line">
							{agenda.map((day) => <CalendarDropZone key={day} className="px-4 py-3"
								target={{ kind: "day", day }} disabled={Boolean(busy) || day < today || !availableSlots(day).length}>
								<h3 className="text-sm font-medium">{dayLabel.format(day)}</h3>
								{dayEntries(day)}
							</CalendarDropZone>)}
							{!agenda.length && <div className="p-4"><Note>No published posts or upcoming slots this month.</Note></div>}
						</div>
					)}
				</div>
				<div className="seo-calendar-drawer-rail">
					<Button icon={ArticleIcon} size="sm" shape="square" variant={drawer.open ? "primary" : "secondary"}
						className="seo-calendar-drawer-toggle" aria-label={drawer.label} aria-expanded={drawer.open}
						aria-controls={drawerId} title={drawer.label} onClick={drawer.toggle} />
					<CalendarDropZone className="seo-calendar-drawer-viewport" target={{ kind: "queue" }} disabled={!drawer.open || Boolean(busy)}>
						<aside id={drawerId} aria-label="Writing queue" {...(!drawer.open ? { inert: "" } : {})} data-open={drawer.open || undefined}
							className="seo-calendar-drawer bg-kumo-base">
							<div className="seo-calendar-drawer-header">
								<h3 className="ps-3 text-sm font-medium">Writing queue</h3>
								<Button size="sm" shape="square" variant="ghost"
									icon={drawer.pinned ? PushPinSlashIcon : PushPinIcon} aria-label="Pin writing queue" aria-pressed={drawer.pinned}
									title={drawer.pinned ? "Unpin writing queue" : "Pin writing queue"} onClick={drawer.togglePin} />
							</div>
							<div className="seo-calendar-queue flex min-w-0 flex-col gap-2 py-3 ps-3">
								{active && <Button size="sm" variant="ghost" onClick={() => setSelected("")}>Clear selection</Button>}
								{active && activeSlot !== undefined && (
									<Button size="sm" variant="secondary" disabled={Boolean(busy)} onClick={() => void assign(active.id, null)}>Return to queue</Button>
								)}
								{inQueue.map((item, index) => (
									<CalendarDropZone key={item.id} target={{ kind: "queue-item", itemId: item.id, index }} disabled={!drawer.open || Boolean(busy)}>
										<CalendarItem item={item} queueIndex={index} metrics={data.keywordMetrics[item.id]} selected={selected === item.id} disabled={!drawer.open || Boolean(busy)}
											onSelect={() => setSelected(selected === item.id ? "" : item.id)} />
									</CalendarDropZone>
								))}
								{!inQueue.length && <Note>No queued keywords.</Note>}
								<Note>Drag to reorder, move to a time slot, or return a scheduled post to the queue.</Note>
							</div>
						</aside>
					</CalendarDropZone>
				</div>
			</div>
		</section>
	);
	return <CalendarDnd onDrop={drop}>{calendar}</CalendarDnd>;
}
