import type { CSSProperties } from "react";
import type { AuditArchive, AuditSeverity } from "../../../lib/audit-types";
import { TONES, type Tone } from "../../kit";
import type { AuditHealthResponse } from "./types";

const emptyArchive: AuditArchive = { runs: [], report: null };

export function auditDashboardData(data: AuditHealthResponse) {
	if (data.audit) return data.audit;
	return {
		archive: emptyArchive,
		domain: null,
		legacy: data.summaries.crawl,
		currentIssues: Boolean(data.summaries.crawl),
	};
}

export const SEVERITY_LABELS: Record<AuditSeverity, string> = { error: "Error", warning: "Warning", notice: "Notice" };
export const SEVERITY_TONES = { error: "red", warning: "orange", notice: "blue" } as const;
export const PAGE_HEALTH_LABELS = {
	healthy: "Healthy",
	needsImprovement: "Needs Improvement",
	withIssues: "With Issues",
} as const;
export const PAGE_HEALTH_TONES = { healthy: "green", needsImprovement: "orange", withIssues: "red" } as const;

export function scoreStatus(score: number | null): { label: string; tone: Tone } {
	if (score === null) return { label: "Awaiting score", tone: "gray" };
	if (score >= 90) return { label: "Excellent", tone: "green" };
	if (score >= 75) return { label: "Good", tone: "blue" };
	if (score >= 50) return { label: "Needs Improvement", tone: "orange" };
	return { label: "Poor", tone: "red" };
}

export const toneStyle = (tone: Tone): CSSProperties => ({ "--tone": TONES[tone] } as CSSProperties);

const auditDateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export const formatAuditTime = (date: string) => auditDateTime.format(new Date(date));

export const difference = (current: number | null, previous: number | null | undefined) =>
	current === null || previous == null ? null : current - previous;

export function localDate(ago = 0) {
	const date = new Date();
	date.setDate(date.getDate() - ago);
	const month = String(date.getMonth() + 1).padStart(2, "0");
	const day = String(date.getDate()).padStart(2, "0");
	return `${date.getFullYear()}-${month}-${day}`;
}

export const ISSUE_DESCRIPTIONS: Record<string, string> = {
	broken_link: "Links point to destinations that return an error.",
	canonical_error: "Canonical URLs are broken, redirect, or form a chain.",
	redirect_chain: "Visitors and crawlers are sent through multiple redirects.",
	duplicate_content: "Multiple pages contain the same or very similar content.",
	no_structured_data: "Structured data is missing or contains errors.",
	hreflang: "Language or regional page annotations need correction.",
};
