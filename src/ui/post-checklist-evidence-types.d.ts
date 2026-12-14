import type { AuditedPage } from "../lib/audit-types";
import type { KeywordRecord, LinkNode, PageOutline } from "../types";

export interface ChecklistResearch {
	keyword: string;
	pages: PageOutline[];
}

export interface ChecklistEvidence {
	competitors: ChecklistResearch | null;
	links: LinkNode[] | null;
	crawled: AuditedPage | undefined;
	keywordRecord: KeywordRecord | undefined;
}
