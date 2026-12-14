import type { ScheduleRow } from "./content-schedule-editor-types";

export function withScheduleDraft(rows: ScheduleRow[], previous?: ScheduleRow): ScheduleRow[] {
	const usedMinutes = new Set(rows.map((row) => row.minute));
	if (previous && !usedMinutes.has(previous.minute)) return [...rows, previous];
	for (let offset = 0; offset < 1440; offset++) {
		const minute = (9 * 60 + offset) % 1440;
		if (!usedMinutes.has(minute)) return [...rows, { id: `new-${rows.length}`, minute, days: [], draft: true }];
	}
	return rows;
}

export function editScheduleRow(rows: ScheduleRow[], id: string, edit: (row: ScheduleRow) => Partial<ScheduleRow>): ScheduleRow[] {
	const current = rows.find((row) => row.id === id);
	if (!current) return rows;
	const next = { ...current, ...edit(current), draft: undefined };
	if (rows.some((row) => row.id !== id && !row.draft && row.minute === next.minute)) return rows;
	const updated = rows.filter((row) => !row.draft || row.id === id).map((row) => row.id === id ? next : row);
	return withScheduleDraft(updated, rows.find((row) => row.draft && row.id !== id));
}
