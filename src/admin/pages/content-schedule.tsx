import { Banner, Button, Tabs, useKumoToastManager } from "@cloudflare/kumo";
import { CalendarBlankIcon, CaretLeftIcon, CaretRightIcon, ColumnsIcon, GridFourIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useView } from "../api";
import { Note, Page } from "../ui";
import { ContentCalendar } from "./content-calendar";
import { savePublicationSchedule } from "./content-calendar-publication";
import type { CalendarView } from "./content-calendar-types";
import type { PublishedCalendarPost } from "../../lib/queue-schedule-types";
import { monthLabel, monthStart } from "./content-calendar-utils";
import { ContentManagement } from "./content-management";
import type { ContentScheduleProps } from "./content-schedule-editor-types";

const VIEWS = [
	{ value: "month", name: "Month", Icon: GridFourIcon },
	{ value: "agenda", name: "Agenda", Icon: ColumnsIcon },
].map(({ value, name, Icon }) => ({
	value,
	label: <span title={name}><Icon size={16} aria-hidden="true" /><span className="sr-only">{name}</span></span>,
}));

export function ContentSchedule({ openAutomation = false }: ContentScheduleProps) {
	const { data, error, busy, run } = useView("calendarQueue", 10_000);
	const history = useView("calendarHistory", 60_000);
	const toasts = useKumoToastManager();
	const [month, setMonth] = useState(() => monthStart(Date.now()));
	const [view, setView] = useState<CalendarView>("month");
	const [saving, setSaving] = useState(false);
	const savePublication = async (post: PublishedCalendarPost, time: number | null) => {
		if (saving) return;
		setSaving(true);
		try {
			await savePublicationSchedule(post, time);
			toasts.add({ title: time === null ? "Update schedule removed" : "Update scheduled", variant: "default" });
		} catch (error) {
			toasts.add({ title: error instanceof Error ? error.message : "Could not update the schedule", variant: "error" });
		} finally {
			await history.reload();
			setSaving(false);
		}
	};
	return (
		<Page
			data={data}
			error={error}
			afterSection={
				<div className="flex flex-wrap items-center gap-2">
					<Button size="sm" shape="square" variant="secondary" icon={CalendarBlankIcon} aria-label="Today" title="Today" onClick={() => setMonth(monthStart(Date.now()))} />
					<Button size="sm" shape="square" variant="ghost" icon={CaretLeftIcon} aria-label="Previous month" onClick={() => setMonth(monthStart(month, -1))} />
					<h2 className="text-base font-medium" aria-live="polite">{monthLabel.format(month)}</h2>
					<Button size="sm" shape="square" variant="ghost" icon={CaretRightIcon} aria-label="Next month" onClick={() => setMonth(monthStart(month, 1))} />
				</div>
			}
			actions={
				<div className="flex flex-wrap items-center gap-2">
					<Tabs size="sm" tabs={VIEWS} value={view} onValueChange={(value) => setView(value === "agenda" ? "agenda" : "month")} />
					{data && <ContentManagement data={data} busy={busy} run={run} openAutomation={openAutomation} />}
				</div>
			}
		>
			{(data) => (
				<>
					{history.error && <Banner variant="error">Published posts: {history.error}</Banner>}
					<ContentCalendar data={data} busy={busy || (saving ? "publication" : "")} run={run} posts={history.data?.posts ?? []} month={month} view={view}
						onSchedulePost={(post, time) => void savePublication(post, time)}
						onUnschedulePost={(post) => void savePublication(post, null)} />
					{history.data?.truncated && <Note>Publication history shows the posts available within the plugin’s collection limit.</Note>}
				</>
			)}
		</Page>
	);
}
