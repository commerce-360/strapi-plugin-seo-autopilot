import { Popover } from "@cloudflare/kumo";
import type { ComponentProps } from "react";

export function SchedulePopover({ align = "start", className, children }: Pick<
	ComponentProps<typeof Popover.Positioner>, "align"
> & Pick<ComponentProps<typeof Popover.Popup>, "className" | "children">) {
	return (
		<Popover.Portal>
			<Popover.Positioner side="bottom" align={align}>
				<Popover.Popup className={className} style={{
					boxSizing: "border-box",
					maxHeight: "min(300px, var(--available-height, 300px))",
					overflowY: "auto",
					overscrollBehavior: "contain",
				}}>
					{children}
				</Popover.Popup>
			</Popover.Positioner>
		</Popover.Portal>
	);
}
