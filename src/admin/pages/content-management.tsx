import { Button, Dialog } from "@cloudflare/kumo";
import { CalendarBlankIcon, GearIcon, XIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { ScheduleEditor } from "./content-schedule-editor";
import type { ContentManagementProps } from "./content-schedule-editor-types";
import { Automation } from "./queue";

const DIALOG_STYLES = `
.seo-content-management-dialog { height: 36rem; }
`;

const SECTIONS = [
	{ id: "schedule", label: "Schedule", icon: CalendarBlankIcon },
	{ id: "automation", label: "Automation", icon: GearIcon },
] as const;

export function ContentManagement({ openAutomation = false, ...props }: ContentManagementProps) {
	const [open, setOpen] = useState(openAutomation);
	const [section, setSection] = useState<(typeof SECTIONS)[number]["id"]>(openAutomation ? "automation" : "schedule");
	const [timeZone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");

	const showingSchedule = section === "schedule";

	return (
		<Dialog.Root open={open} onOpenChange={setOpen}>
			<style>{DIALOG_STYLES}</style>
			<Dialog.Trigger render={(trigger) => <Button {...trigger} size="sm" variant="secondary">Manage</Button>} />
			<Dialog size="xl" className="seo-content-management-dialog flex flex-col overflow-hidden lg:w-4xl">
				<header className="flex shrink-0 items-center justify-between gap-2 border-b border-kumo-line px-4 py-3 sm:px-6">
					<Dialog.Title className="flex min-w-0 items-baseline gap-2">
						<span className="shrink-0 whitespace-nowrap">{showingSchedule ? "Weekly schedule" : "Automation"}</span>
						{showingSchedule && <span className="truncate text-sm font-normal text-kumo-subtle" title={timeZone}>- {timeZone}</span>}
					</Dialog.Title>
					<Dialog.Close render={(close) => (
						<Button {...close} size="sm" shape="square" variant="ghost" icon={XIcon} aria-label="Close" />
					)} />
				</header>
				{open && (
					<div className="flex min-h-0 min-w-0 flex-1">
						<div className="min-w-0 flex-1 overflow-hidden">
							<section hidden={!showingSchedule} className="h-full" aria-label="Schedule">
								<ScheduleEditor {...props} timeZone={timeZone} onSaved={() => setOpen(false)} />
							</section>
							<div hidden={showingSchedule} className="h-full">
								<Automation {...props} />
							</div>
						</div>
						<nav aria-label="Content settings" className="flex shrink-0 flex-col gap-1 border-s border-kumo-line p-2 sm:w-48 sm:p-3">
							{SECTIONS.map(({ id, label, icon }) => (
								<Button key={id} size="base" variant="ghost" icon={icon} aria-pressed={section === id}
									className="w-full shrink-0 justify-start text-sm aria-pressed:bg-kumo-tint aria-pressed:text-kumo-link sm:text-base"
									onClick={() => setSection(id)}>
									{label}
								</Button>
							))}
						</nav>
					</div>
				)}
			</Dialog>
		</Dialog.Root>
	);
}
