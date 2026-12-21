import type { AuditCategory, AuditIssueGroup, AuditSeverity, CategoryCounts, SeverityCounts } from "./audit-types";

export const AUDIT_SEVERITIES = ["error", "warning", "notice"] as const;

export const AUDIT_CATEGORIES: { key: AuditCategory; label: string }[] = [
	{ key: "technical", label: "Technical SEO" },
	{ key: "onpage", label: "On-Page SEO" },
	{ key: "content", label: "Content" },
	{ key: "structure", label: "Site Structure" },
	{ key: "performance", label: "Performance" },
	{ key: "aeo", label: "AEO & Structured Data" },
];

const ISSUE_CATEGORY: Record<string, AuditCategory> = {
	page_response: "technical", no_h1_tag: "onpage", title_missing: "onpage", title_long: "onpage", description_missing: "onpage",
	description_length: "onpage", duplicate_title: "onpage", keyword_title: "onpage",
	keyword_h1: "onpage", keyword_intro: "content", thin_content: "content",
	no_subheadings: "content", image_alt: "content", duplicate_content: "content",
	no_internal_links: "structure", orphan: "structure", generic_anchor: "structure",
	slug_long: "structure", broken_link: "structure", redirect_chain: "technical",
	canonical_error: "technical", hreflang: "technical", noindex: "technical",
	not_in_sitemap: "technical", no_structured_data: "aeo", slow_lcp: "performance",
	slow_inp: "performance", high_cls: "performance", low_score: "performance",
	speed_unknown: "performance",
};

export const issueCategory = (type: string): AuditCategory =>
	Object.hasOwn(ISSUE_CATEGORY, type) ? ISSUE_CATEGORY[type]! : "technical";

export function auditPageKey(url: string): string {
	try {
		const page = new URL(url);
		page.hash = "";
		return page.href;
	} catch {
		return url;
	}
}

const emptyCounts = (): SeverityCounts => ({ error: 0, warning: 0, notice: 0 });

type Finding = { type: string; severity: AuditSeverity; url: string };

export function auditCategories(issues: Finding[]): CategoryCounts {
	const categories: CategoryCounts = {
		technical: emptyCounts(), onpage: emptyCounts(), content: emptyCounts(),
		structure: emptyCounts(), performance: emptyCounts(), aeo: emptyCounts(),
	};
	for (const { type, severity } of issues) categories[issueCategory(type)][severity]++;
	return categories;
}

export function issueTotals(categories: CategoryCounts): SeverityCounts {
	const totals = emptyCounts();
	for (const counts of Object.values(categories)) {
		for (const severity of AUDIT_SEVERITIES) totals[severity] += counts[severity];
	}
	return totals;
}

export const issueCount = (counts: SeverityCounts) => counts.error + counts.warning + counts.notice;

export const TOP_AUDIT_ISSUE_LIMIT = 9;

export function topAuditIssues(issues: Finding[]): AuditIssueGroup[] {
	const byType = new Map<string, { type: string; severity: AuditSeverity; count: number; pages: Set<string> }>();
	for (const { type, severity, url } of issues) {
		const key = `${severity}:${type}`;
		const group = byType.get(key) ?? { type, severity, count: 0, pages: new Set() };
		group.count++;
		if (url) group.pages.add(auditPageKey(url));
		byType.set(key, group);
	}
	return [...byType.values()]
		.sort((a, b) => AUDIT_SEVERITIES.indexOf(a.severity) - AUDIT_SEVERITIES.indexOf(b.severity) ||
			b.pages.size - a.pages.size || b.count - a.count || a.type.localeCompare(b.type))
		.slice(0, TOP_AUDIT_ISSUE_LIMIT)
		.map(({ pages, ...group }) => ({ ...group, pages: pages.size }));
}
