export type AuditSeverity = "error" | "warning" | "notice";
export type AuditCategory = "technical" | "onpage" | "content" | "structure" | "performance" | "aeo";
export type SeverityCounts = Record<AuditSeverity, number>;
export type CategoryCounts = Record<AuditCategory, SeverityCounts>;
export type PageHealth = "healthy" | "needsImprovement" | "withIssues";

export interface AuditRun {
	id: string;
	date: string;
	score: number | null;
	pageCount: number;
	coverage: string;
	partial: boolean;
	categories: CategoryCounts;
}

export interface AuditedPage {
	url: string;
	statusCode?: number;
	h1Count?: number;
	imageBytes?: number;
	inboundLinks?: number;
	health: PageHealth;
}

export interface AuditIssueGroup {
	type: string;
	severity: AuditSeverity;
	pages: number;
	count: number;
}

export interface AuditReport {
	runId: string;
	pages: AuditedPage[];
	topIssues: AuditIssueGroup[];
}

export interface AuditArchive {
	runs: AuditRun[];
	report: AuditReport | null;
}
