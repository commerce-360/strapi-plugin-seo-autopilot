import { Button, Collapsible } from "@cloudflare/kumo";
import { CaretRightIcon, CheckCircleIcon, InfoIcon, WarningIcon } from "@phosphor-icons/react";
import type { PostChecklistSection as Section } from "../ui/post-checklist-types";

const STATUS = {
	pass: { Icon: CheckCircleIcon, label: "Passed", color: "text-kumo-success" },
	warning: { Icon: WarningIcon, label: "Needs review", color: "text-kumo-warning" },
	info: { Icon: InfoIcon, label: "Information", color: "text-kumo-subtle" },
};

export function PostChecklistSection({ title, rows }: Section) {
	const completed = rows.filter(({ status }) => status === "pass").length;
	const total = rows.filter(({ status }) => status !== "info").length;
	const complete = total > 0 && completed === total;
	const progress = total ? `${completed} of ${total} automatic checks passed` : "No automatic checks available";

	return (
		<Collapsible.Root className="seo-checklist-group" defaultOpen>
			<h4>
				<Collapsible.Trigger
					className="seo-checklist-section-toggle w-full justify-start px-0"
					render={<Button type="button" size="sm" variant="ghost" />}
				>
					<CaretRightIcon size={12} className="seo-checklist-section-caret shrink-0 text-kumo-subtle" aria-hidden="true" />
					<span className="min-w-0 flex-1 truncate text-start font-semibold" title={title}>{title}</span>
					<span className="ml-auto flex shrink-0 items-center gap-1 tabular-nums text-kumo-subtle" title={progress}>
						{complete && <CheckCircleIcon size={16} weight="fill" className="text-kumo-success" aria-hidden="true" />}
						<span aria-hidden="true">{completed} / {total}</span>
						<span className="sr-only">{progress}</span>
					</span>
				</Collapsible.Trigger>
			</h4>
			<Collapsible.Panel>
				<ul className="m-0 flex list-none flex-col gap-2 px-0 pt-2">
					{rows.map(({ label, detail, status }) => {
						const { Icon, label: statusLabel, color } = STATUS[status];
						return (
							<li key={label} className="flex items-start gap-2">
								<Icon size={16} weight={status === "pass" ? "regular" : "fill"} className={`shrink-0 ${color}`} aria-hidden="true" />
								<span className="min-w-0 truncate" title={`${label} · ${detail}`}>
									<span className="sr-only">{statusLabel}. </span>
									<strong className="font-medium">{label}</strong>
									<span className="text-kumo-subtle"> · {detail}</span>
								</span>
							</li>
						);
					})}
				</ul>
			</Collapsible.Panel>
		</Collapsible.Root>
	);
}
