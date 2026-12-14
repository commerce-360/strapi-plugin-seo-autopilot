import type { Select } from "@cloudflare/kumo";
import type { ComponentProps } from "react";
import type { AuditCategory, AuditRun, AuditSeverity } from "../../../lib/audit-types";
import type { Views } from "../../../views";

type HealthView = Views["health"];

// A running older plugin still serves the original health response.
export type AuditHealthResponse = Omit<HealthView, "audit"> & Partial<Pick<HealthView, "audit">>;

export interface DashboardProps {
	data: AuditHealthResponse;
}

export interface IssueFilter {
	category?: AuditCategory;
	severity?: AuditSeverity;
	type?: string;
}

export type AuditPanel =
	| { kind: "score" }
	| { kind: "issues"; filter: IssueFilter }
	| { kind: "pages" }
	| { kind: "history"; audit: AuditRun };

export type AuditSelectProps = Omit<ComponentProps<typeof Select<string>>, "items"> & {
	items: Record<string, string>;
};
