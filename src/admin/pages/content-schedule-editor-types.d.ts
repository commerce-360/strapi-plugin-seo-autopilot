import type { QueueProps } from "./content-queue-types";

export interface ContentScheduleProps {
	openAutomation?: boolean;
}
export type ContentManagementProps = QueueProps & ContentScheduleProps;

export type ScheduleEditorProps = QueueProps & { timeZone: string; onSaved: () => void };
export type ScheduleTimePickerProps = { minute: number; usedMinutes: ReadonlySet<number>; onChange: (minute: number) => void };

export interface ScheduleRow {
	id: string;
	minute: number;
	days: number[];
	draft?: boolean;
}
