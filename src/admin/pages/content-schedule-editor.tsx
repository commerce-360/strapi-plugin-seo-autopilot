import { Button, Checkbox, Dialog, Popover, Select, Table } from "@cloudflare/kumo";
import { useState } from "react";
import { MINUTE_MS, normalizeQueueSchedule, queueSchedule, queueTimeZone } from "../../lib/queue-schedule";
import { scheduleInTimeZone } from "../../lib/queue-time-zone";
import { ARTICLE_FORMATS, writingFormats } from "../../lib/writing-formats";
import { ActionButton, Note } from "../ui";
import { clockHour, clockLabel, clockPeriod, scheduleRows, toMinute, WEEKDAYS } from "./content-calendar-utils";
import type { ScheduleEditorProps, ScheduleTimePickerProps } from "./content-schedule-editor-types";
import { editScheduleRow, withScheduleDraft } from "./content-schedule-editor-utils";
import { ContentSettingsSection } from "./content-settings-section";
import { SchedulePopover } from "./content-schedule-popover";
import { LENGTHS } from "./writer";

const HOURS = Array.from({ length: 12 }, (_, index) => index + 1);
const MINUTES = Array.from({ length: 59 }, (_, index) => index + 1);
const PERIODS = ["AM", "PM"];

function ScheduleTimePicker({ minute, usedMinutes, onChange }: ScheduleTimePickerProps) {
	const hour = clockHour(minute);
	const minutes = minute % 60;
	const period = clockPeriod(minute);
	return (
		<Popover.Root>
			<Popover.Trigger render={(props) => (
				<Button {...props} variant="secondary" size="sm" className="whitespace-nowrap tabular-nums">
					{clockLabel.format(minute * MINUTE_MS)}
				</Button>
			)} />
			<SchedulePopover align="center" className="p-2">
				<div className="grid min-h-0 grid-cols-3 gap-2" style={{ gridTemplateRows: "minmax(0, 1fr)" }}>
					<div role="group" aria-label="Hour" className="flex min-h-0 flex-col gap-1 overflow-y-auto overscroll-contain">
						{HOURS.map((value) => <Button key={value} size="sm" className="shrink-0" variant={hour === value ? "primary" : "ghost"} aria-pressed={hour === value}
							disabled={usedMinutes.has(toMinute(value, minutes, period))}
							onClick={() => onChange(toMinute(value, minutes, period))}>{value}</Button>)}
					</div>
					<div role="group" aria-label="Minutes" className="flex min-h-0 flex-col gap-1 overflow-y-auto overscroll-contain">
						{(minutes === 0 ? [0, ...MINUTES] : MINUTES).map((value) => <Button key={value} size="sm" className="shrink-0" variant={minutes === value ? "primary" : "ghost"} aria-pressed={minutes === value}
							disabled={usedMinutes.has(toMinute(hour, value, period))}
							onClick={() => onChange(toMinute(hour, value, period))}>{String(value).padStart(2, "0")}</Button>)}
					</div>
					<div role="group" aria-label="AM or PM" className="flex flex-col gap-1">
						{PERIODS.map((value) => <Button key={value} size="sm" variant={period === value ? "primary" : "ghost"} aria-pressed={period === value}
							disabled={usedMinutes.has(toMinute(hour, minutes, value))}
							onClick={() => onChange(toMinute(hour, minutes, value))}>{value}</Button>)}
					</div>
				</div>
			</SchedulePopover>
		</Popover.Root>
	);
}

export function ScheduleEditor({ data: { queue }, busy, run, timeZone, onSaved }: ScheduleEditorProps) {
	const [initialSlots] = useState(() =>
		normalizeQueueSchedule(scheduleInTimeZone(queueSchedule(queue), queueTimeZone(queue), timeZone)));
	const [rows, setRows] = useState(() => withScheduleDraft(scheduleRows(initialSlots)));
	const [formats, setFormats] = useState(() => writingFormats(queue.formats, queue.format));
	const [sections, setSections] = useState(String(queue.sections));
	const save = async () => {
		const weeklySlots = normalizeQueueSchedule(rows.flatMap(({ minute, days }) => days.map((day) => ({ day, minute }))));
		const result = await run("queue_schedule", { values: {
			weeklySlots,
			timeZone,
			keepSchedule: JSON.stringify(weeklySlots) === JSON.stringify(initialSlots),
			formats, sections,
		} });
		if (result?.type === "success") onSaved();
	};

	return (
		<ContentSettingsSection actions={
			<>
				{queueSchedule(queue).length > 0 && (
					<ActionButton id="queue_pause" size="base" value={queue.paused ? "off" : "on"} busy={busy} run={run}>
						{queue.paused ? "Resume" : "Pause"}
					</ActionButton>
				)}
				<div className="ms-auto flex flex-wrap justify-end gap-2">
					<Dialog.Close render={(props) => <Button {...props} size="base" variant="secondary" disabled={Boolean(busy)}>Cancel</Button>} />
					<Button size="base" variant="primary" loading={busy === "queue_schedule:"} disabled={Boolean(busy) || formats.length === 0}
						onClick={() => void save()}>Save schedule</Button>
				</div>
			</>
		}>
			<div className="min-w-0 overflow-x-auto">
				<Table>
					<Table.Header><Table.Row>
						<Table.Head aria-label={`Time (${timeZone})`} />
						{WEEKDAYS.map((day) => <Table.Head key={day}>{day}</Table.Head>)}
					</Table.Row></Table.Header>
					<Table.Body>
						{rows.map((row) => (
							<Table.Row key={row.id} aria-label={row.draft ? "New schedule time" : undefined}>
								<Table.Cell>
									<ScheduleTimePicker minute={row.minute} usedMinutes={new Set(rows.filter((other) => !other.draft && other.id !== row.id).map((other) => other.minute))} onChange={(minute) => {
										if (minute !== row.minute) setRows((current) => editScheduleRow(current, row.id, () => ({ minute })));
									}} />
								</Table.Cell>
								{WEEKDAYS.map((label, index) => {
									const day = (index + 1) % 7;
									return <Table.Cell key={label}><Checkbox checked={row.days.includes(day)} aria-label={`${label} at ${clockLabel.format(row.minute * MINUTE_MS)}`}
										onCheckedChange={(checked) => setRows((current) => editScheduleRow(current, row.id, (item) => ({
											days: checked ? [...item.days, day] : item.days.filter((value) => value !== day),
										})))} /></Table.Cell>;
								})}
							</Table.Row>
						))}
					</Table.Body>
				</Table>
			</div>
			<div className="border-t border-kumo-line px-6 py-4">
				<div className="grid grid-cols-2 items-start gap-4">
					<div className="flex min-w-0 flex-col gap-1">
						<Select<keyof typeof ARTICLE_FORMATS, true>
							label="Formats" className="w-full" multiple items={ARTICLE_FORMATS} value={formats} onValueChange={setFormats}
							renderValue={(values) => values.map((format) => ARTICLE_FORMATS[format]).join(", ")} />
						<Note>New drafts rotate through the selected formats.</Note>
					</div>
					<Select label="Length" className="w-full" value={sections} onValueChange={(value) => setSections(String(value))} items={LENGTHS} />
				</div>
			</div>
		</ContentSettingsSection>
	);
}
