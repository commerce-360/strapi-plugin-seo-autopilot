import { currentSite } from "../../../strapi/admin/client";
import { Badge, Button, Popover } from "@cloudflare/kumo";
import { useDndContext, useDndMonitor, useDraggable, useDroppable } from "@dnd-kit/core";
import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { compact, number } from "../../lib/format";
import { contentHref } from "../api";
import type { CalendarDragSource, CalendarDropTarget, CalendarItemProps, CalendarOverflowProps, CalendarPostDetailsProps, PublishedCalendarItemProps } from "./content-calendar-types";
import { clockLabel, dayLabel, utcDay } from "./content-calendar-utils";
import { SchedulePopover } from "./content-schedule-popover";

function CalendarPostDetails({ title, description, time, status, action }: CalendarPostDetailsProps) {
	return (
		<SchedulePopover className="w-72 max-w-full gap-2">
			<Popover.Title className="break-words">{title}</Popover.Title>
			<Popover.Description className="break-words">{description || "No description available."}</Popover.Description>
			<time className="text-xs text-kumo-subtle" dateTime={new Date(time).toISOString()}>
				{status} · {dayLabel.format(time)} · {clockLabel.format(time)} UTC
			</time>
			{action && <div className="flex justify-end">{action}</div>}
		</SchedulePopover>
	);
}

export function CalendarItem({ item, details, selected, onSelect, queueIndex, metrics, disabled }: CalendarItemProps) {
	const [open, setOpen] = useState(false);
	const { active } = useDndContext();
	const origin = details ? "calendar" : "queue";
	const { attributes, isDragging, listeners, setActivatorNodeRef, setNodeRef } = useDraggable({
		id: `${origin}:${item.id}`,
		disabled,
		data: { itemId: item.id, title: item.keyword, origin, queueIndex } satisfies CalendarDragSource,
	});
	const time = details && clockLabel.format(details.time);
	const { difficulty, volume } = metrics ?? {};
	const queueLabel = [
		item.keyword,
		difficulty == null ? "" : `Keyword difficulty ${difficulty} out of 100`,
		volume == null ? "" : `${number(volume)} monthly searches`,
	].filter(Boolean).join(" · ");
	const chip = (
		<Button
			{...attributes}
			ref={setActivatorNodeRef}
			disabled={disabled}
			size="sm"
			variant={details ? "ghost" : selected ? "primary" : "secondary"}
			aria-pressed={isDragging || (details ? undefined : selected)}
			aria-label={time ? `${item.keyword} at ${time}` : queueLabel}
			title={details ? undefined : queueLabel}
			className={details
				? `h-auto min-h-0 w-full min-w-0 cursor-grab justify-start gap-1 overflow-hidden px-2 py-1 text-xs font-normal active:cursor-grabbing${selected ? " ring-1 ring-inset ring-kumo-link" : ""}`
				: "w-full min-w-0 cursor-grab justify-start gap-1 overflow-hidden active:cursor-grabbing"}
			onClick={onSelect}
		>
			{details && <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-kumo-warning" />}
			{time && <span className="shrink-0 tabular-nums">{time}</span>}
			{difficulty != null && <Badge variant={difficulty < 30 ? "success" : difficulty < 60 ? "warning" : "error"}>KD {difficulty}</Badge>}
			{volume != null && <Badge variant="info" icon={MagnifyingGlassIcon}>{compact(volume, 1_000)}</Badge>}
			<span className="truncate">{item.keyword}</span>
		</Button>
	);
	return (
		<div ref={setNodeRef} className={`seo-calendar-drag-source min-w-0${details ? " rounded-md bg-kumo-tint" : ""}`} data-dragging={isDragging || undefined}
			onMouseDownCapture={(event) => { if (event.currentTarget.contains(event.target as Node)) listeners?.onMouseDown?.(event); }}
			onTouchStartCapture={(event) => { if (event.currentTarget.contains(event.target as Node)) listeners?.onTouchStart?.(event); }}
			onKeyDownCapture={event=>listeners?.onKeyDown?.(event)}>
			{details ? (
				<Popover.Root open={open && !active} onOpenChange={(next) => setOpen(next && !active)}>
					<Popover.Trigger openOnHover={!active} delay={250} closeDelay={180} render={chip} />
					<CalendarPostDetails title={item.keyword} description={details.description} time={details.time} status="Scheduled"
						action={<Button size="sm" variant="secondary" disabled={disabled} onClick={() => {
							setOpen(false);
							details.onRemove();
						}}>Remove</Button>}
					/>
				</Popover.Root>
			) : chip}
		</div>
	);
}

export function PublishedCalendarItem({ post, scheduled, onRemove }: PublishedCalendarItemProps) {
	const time = Date.parse(scheduled && post.scheduledAt ? post.scheduledAt : post.publishedAt);
	const status = scheduled ? "Scheduled update" : "Published";
	const { active } = useDndContext();
	const { attributes, isDragging, listeners, setActivatorNodeRef, setNodeRef } = useDraggable({
		disabled: !currentSite().cron || !currentSite().collections.some(c => c.alias === post.collection && c.publish),
		id: `content:${post.collection}:${post.id}:${scheduled ? "schedule" : "history"}`,
		data: { itemId: post.id, title: post.title, origin: "published", post } satisfies CalendarDragSource,
	});
	return (
		<div ref={setNodeRef} className="seo-calendar-drag-source min-w-0 rounded-md bg-kumo-tint" data-dragging={isDragging || undefined}
			onMouseDownCapture={(event) => { if (event.currentTarget.contains(event.target as Node)) listeners?.onMouseDown?.(event); }}
			onTouchStartCapture={(event) => { if (event.currentTarget.contains(event.target as Node)) listeners?.onTouchStart?.(event); }}
			onKeyDownCapture={(event) => { if (event.currentTarget.contains(event.target as Node)) listeners?.onKeyDown?.(event); }}>
			<Popover.Root>
				<Popover.Trigger nativeButton={false} openOnHover={!active} delay={250} closeDelay={180} render={
					<a {...attributes} ref={setActivatorNodeRef} role={undefined} href={contentHref(post.collection, post.id)} draggable={false}
						className="flex min-w-0 cursor-grab items-center gap-1 px-2 py-1 text-xs text-kumo-default active:cursor-grabbing"
						aria-label={`${status} ${clockLabel.format(time)}: ${post.title}`}>
						<span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${scheduled ? "bg-kumo-link" : "bg-kumo-success"}`} />
						{scheduled && <span className="shrink-0 tabular-nums">{clockLabel.format(time)}</span>}
						<span className="truncate">{post.title}</span>
					</a>
				} />
				<CalendarPostDetails title={post.title} description={post.description} time={time} status={status}
					action={onRemove && <Button size="sm" variant="secondary" onClick={onRemove}>Remove schedule</Button>} />
			</Popover.Root>
		</div>
	);
}

export function CalendarOverflow({ day, count, children }: CalendarOverflowProps) {
	const [open, setOpen] = useState(false);
	const popup = useRef<HTMLDivElement>(null);
	const openedForDrag = useRef(false);
	const { active, activeNode } = useDndContext();
	const { isOver, setNodeRef } = useDroppable({
		id: `overflow:${day}`,
		data: { kind: "overflow", day } satisfies CalendarDropTarget,
		disabled: day < utcDay(Date.now()),
	});
	const draggingFromPopup = !!activeNode && !!popup.current?.contains(activeNode);
	useEffect(() => {
		if (!active || !isOver || open) return;
		const timer = window.setTimeout(() => {
			openedForDrag.current = true;
			setOpen(true);
		}, 180);
		return () => window.clearTimeout(timer);
	}, [active, isOver, open]);
	const closeAfterDrag = () => {
		if (openedForDrag.current || draggingFromPopup) setOpen(false);
		openedForDrag.current = false;
	};
	useDndMonitor({ onDragEnd: closeAfterDrag, onDragCancel: closeAfterDrag });
	return (
		<Popover.Root open={open} onOpenChange={(next) => {
			if (next || (!draggingFromPopup && !openedForDrag.current)) setOpen(next);
		}}>
			<div ref={setNodeRef} className="mt-auto" data-calendar-drop="overflow" data-drag-over={isOver || undefined}>
				<Popover.Trigger openOnHover delay={200} closeDelay={200} render={
					<Button size="sm" variant="ghost" className="h-auto min-h-0 w-full justify-start px-1 py-0.5 text-xs leading-tight text-kumo-subtle">
						+{count} more
					</Button>
				} />
			</div>
			<SchedulePopover className="w-72 max-w-full">
				<Popover.Title>{dayLabel.format(day)}</Popover.Title>
				<div ref={popup} className="mt-2 flex shrink-0 flex-col gap-1">
					{children}
				</div>
			</SchedulePopover>
		</Popover.Root>
	);
}
