export type PostChecklistStatus = "pass" | "warning" | "info";

export interface PostChecklistRow {
	label: string;
	detail: string;
	status: PostChecklistStatus;
}

export interface PostChecklistSection {
	title: string;
	rows: PostChecklistRow[];
}
