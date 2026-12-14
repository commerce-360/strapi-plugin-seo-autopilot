import {
	DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, pointerWithin, rectIntersection,
	useDndContext, useDroppable, useSensor, useSensors, type CollisionDetection,
} from "@dnd-kit/core";
import { useState } from "react";
import { createPortal } from "react-dom";
import type { CalendarDndProps, CalendarDragSource, CalendarDropTarget, CalendarDropZoneProps } from "./content-calendar-types";

const PRIORITY = { "queue-item": 0, slot: 0, overflow: 0, day: 1, queue: 1 };

const calendarCollision: CollisionDetection = (args) => {
	if (!args.pointerCoordinates) return rectIntersection(args);
	const { x, y } = args.pointerCoordinates;
	const hit = document.elementFromPoint(x, y);
	if (!hit || hit.closest('[data-calendar-drop="slot"][data-drop-disabled]')) return [];
	const targets = new Map(args.droppableContainers.map((container) => [container.id, container]));
	return pointerWithin(args)
		.filter(({ id }) => targets.get(id)?.node.current?.contains(hit))
		.sort((a, b) => {
			const first = targets.get(a.id)?.data.current as CalendarDropTarget | undefined;
			const second = targets.get(b.id)?.data.current as CalendarDropTarget | undefined;
			return (first ? PRIORITY[first.kind] : 2) - (second ? PRIORITY[second.kind] : 2);
		});
};

const DRAG_STYLE = `
.seo-calendar-drag-source[data-dragging] {
	outline: 1px dashed var(--color-kumo-line);
	outline-offset: -1px;
	border-radius: var(--radius-md, 0.375rem);
}
.seo-calendar-drag-source[data-dragging] > * { opacity: 0; }
[data-calendar-drop="slot"] { position: relative; }
[data-calendar-drop="slot"][data-drag-over], [data-calendar-drop="day"][data-drag-over],
[data-calendar-drop="overflow"][data-drag-over], [data-calendar-drop="queue-item"][data-drag-over]:not([data-insert]) {
	outline: 2px dashed var(--text-color-kumo-link);
	outline-offset: -2px;
	border-radius: var(--radius-md, 0.375rem);
	background: var(--color-kumo-tint);
}
[data-calendar-drop="queue-item"] { position: relative; }
[data-calendar-drop="queue-item"][data-insert]::after {
	position: absolute;
	inset-inline: 0;
	border-top: 2px solid var(--text-color-kumo-link);
	content: "";
	pointer-events: none;
}
[data-calendar-drop="queue-item"][data-insert="before"]::after { top: -3px; }
[data-calendar-drop="queue-item"][data-insert="after"]::after { bottom: -3px; }
[data-calendar-drop="queue"][data-drag-over] .seo-calendar-drawer {
	background: var(--color-kumo-tint);
}
`;

export function CalendarDnd({ onDrop, children }: CalendarDndProps) {
	const [dragging, setDragging] = useState<CalendarDragSource>();
	const sensors = useSensors(
		useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
		useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
		useSensor(KeyboardSensor),
	);
	return (
		<DndContext
			sensors={sensors}
			collisionDetection={calendarCollision}
			onDragStart={({ active }) => setDragging(active.data.current as CalendarDragSource)}
			onDragCancel={() => setDragging(undefined)}
			onDragEnd={({ active, over }) => {
				setDragging(undefined);
				if (over?.data.current && active.data.current) onDrop(active.data.current as CalendarDragSource, over.data.current as CalendarDropTarget);
			}}
		>
			<style>{DRAG_STYLE}</style>
			{children}
			{typeof document !== "undefined" && createPortal(
				<DragOverlay dropAnimation={null} zIndex={100} style={{ pointerEvents: "none" }}>
					{dragging && <div className="truncate rounded-md border border-kumo-line bg-kumo-base px-2 py-1 text-sm text-kumo-default shadow-md">
						{dragging.title}
					</div>}
				</DragOverlay>,
				document.body,
			)}
		</DndContext>
	);
}

export function CalendarDropZone({ target, disabled, publishedOnly, className, children }: CalendarDropZoneProps) {
	const id = target.kind === "slot" ? `slot:${target.time}`
		: target.kind === "queue-item" ? `queue-position:${target.itemId}`
		: target.kind === "queue" ? "queue-drop"
		: `${target.kind}:${target.day}`;
	const { active } = useDndContext();
	const source = active?.data.current as CalendarDragSource | undefined;
	const canDrop = !disabled
		&& (!publishedOnly || source?.origin === "published")
		&& (source?.origin !== "published" || target.kind === "slot")
		&& (target.kind !== "queue-item" || source?.itemId !== target.itemId);
	const { isOver, setNodeRef } = useDroppable({ id, data: target, disabled: !canDrop });
	const over = !!source && isOver && canDrop;
	const insertion = over && target.kind === "queue-item" && source.queueIndex !== undefined
		? (source.queueIndex < target.index ? "after" : "before") : undefined;
	return (
		<div ref={setNodeRef} className={className} data-calendar-drop={target.kind} data-drop-disabled={!canDrop || undefined}
			data-drag-over={over || undefined} data-insert={insertion}>
			{children}
		</div>
	);
}
