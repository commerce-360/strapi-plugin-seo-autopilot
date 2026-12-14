import type { ReactNode } from "react";

export interface TableColumnOptions {
	defaultHidden?: readonly string[];
	leadingItems?: ReactNode;
	/** The table is in a drawer, dialog, or another constrained layout. */
	narrow?: boolean;
}
