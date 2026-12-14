import type { ContentSettingsSectionProps } from "./content-queue-types";

export function ContentSettingsSection({ children, actions, bodyClassName = "" }: ContentSettingsSectionProps) {
	return (
		<div className="flex h-full min-w-0 flex-col">
			<div className={`min-h-0 flex-1 overflow-y-auto overscroll-contain ${bodyClassName}`}>{children}</div>
			<footer className="flex shrink-0 flex-wrap items-start justify-end gap-2 border-t border-kumo-line px-4 py-4 sm:px-6">{actions}</footer>
		</div>
	);
}
