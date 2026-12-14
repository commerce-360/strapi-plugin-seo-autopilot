import type { Icon } from "@phosphor-icons/react";
import type { ReactNode } from "react";

export interface PageToolsProps {
	links?: ReactNode;
	afterSection?: ReactNode;
	actions?: ReactNode;
	range?: boolean;
	subtitle?: ReactNode;
}

export interface NavigationTab {
	label: string;
	Icon: Icon;
}

export interface Subpage extends NavigationTab {
	parent: "dashboard" | "keywords" | "pages" | "content";
}
