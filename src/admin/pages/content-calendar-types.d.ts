import type { ReactNode } from "react";
import type { PublishedCalendarPost } from "../../lib/queue-schedule-types";
import type { QueueKeywordMetrics } from "../../services/queue-types";
import type { QueueItem } from "../../types";
import type { Views } from "../../views";
import type { QueueProps } from "./content-queue-types";

export type CalendarView = "month" | "agenda";
export type QueueDrawerMode = "closed" | "overlay" | "docked" | "closed-docked";
export type CalendarProps = Omit<QueueProps, "data"> & {
	data: Views["calendarQueue"];
	posts: PublishedCalendarPost[];
	month: number;
	view: CalendarView;
	onSchedulePost: (post: PublishedCalendarPost, time: number) => void;
	onUnschedulePost: (post: PublishedCalendarPost) => void;
};
export type CalendarItemProps = {
	item: QueueItem;
	selected: boolean;
	onSelect: () => void;
	disabled: boolean;
	queueIndex?: number;
	metrics?: QueueKeywordMetrics;
	details?: { time: number; description?: string; onRemove: () => void };
};
export interface CalendarPostDetailsProps {
	title: string;
	description?: string;
	time: number;
	status: "Published" | "Scheduled" | "Scheduled update";
	action?: ReactNode;
}
export interface CalendarOverflowProps {
	day: number;
	count: number;
	children: ReactNode;
}

export type CalendarDragSource = {
	itemId: string;
	title: string;
	origin: "queue" | "calendar";
	queueIndex?: number;
} | {
	itemId: string;
	title: string;
	origin: "published";
	queueIndex?: never;
	post: PublishedCalendarPost;
};

export interface PublishedCalendarItemProps {
	post: PublishedCalendarPost;
	scheduled?: boolean;
	onRemove?: () => void;
}


export type CalendarDropTarget =
	| { kind: "slot"; time: number }
	| { kind: "day" | "overflow"; day: number }
	| { kind: "queue" }
	| { kind: "queue-item"; itemId: string; index: number };

export interface CalendarDndProps {
	onDrop: (source: CalendarDragSource, target: CalendarDropTarget) => void;
	children: ReactNode;
}

export interface CalendarDropZoneProps {
	target: CalendarDropTarget;
	disabled?: boolean;
	publishedOnly?: boolean;
	className?: string;
	children: ReactNode;
}
