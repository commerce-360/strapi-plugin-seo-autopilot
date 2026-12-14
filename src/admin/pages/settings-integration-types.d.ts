import type { Icon } from "@phosphor-icons/react";
import type { ReactNode } from "react";

export interface SettingsIntegrationProps {
	name: string;
	description: string;
	icon: Icon;
	requiredStatus?: "configured" | "missing";
	children: ReactNode;
}
