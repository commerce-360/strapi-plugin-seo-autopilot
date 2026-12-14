import type { Views } from "../../views";
import type { Run } from "../api";
import type { useTableColumns } from "../table-columns";
import type { TableSelection } from "../table-selection";
import type { ReactNode } from "react";

export interface QueueProps {
	data: Views["queue"];
	busy: string;
	run: Run;
}

export interface ContentSettingsSectionProps {
	children: ReactNode;
	actions: ReactNode;
	bodyClassName?: string;
}

export interface InventoryTableControls {
	columnControls: ReturnType<typeof useTableColumns>;
	selection: TableSelection;
}

export type WriterQueueData = {
	queue?: Views["queue"];
	writer?: Views["writer"];
};

export type WriterQueueProps = WriterQueueData & InventoryTableControls;
export type DraftsTableProps = Pick<QueueProps, "data"> & InventoryTableControls;
export type WriterQueueActionsProps = WriterQueueData & Omit<QueueProps, "data"> & { selection: TableSelection };
export type DraftActionsProps = Pick<Views["queue"], "posts"> & Omit<QueueProps, "data"> & { selection: TableSelection };

export interface InventoryActionsMenuProps {
	count: number;
	busy: string;
	clear: () => void;
	children: ReactNode;
}
