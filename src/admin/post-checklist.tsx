import { Button } from "@cloudflare/kumo";
import type { ContentEditorPanelContext, ContentEditorPanelExtension } from "@emdash-cms/admin";
import { useEffect, useState } from "react";
import { BODY_FIELDS, SUMMARY_FIELDS } from "../lib/content";
import { EDITOR_COLLECTIONS } from "../manifest";
import type { PostChecklistSection } from "../ui/post-checklist-types";
import { post } from "./api";
import { PostChecklistSection as ChecklistSection } from "./post-checklist-section";

const CHECKLIST_FIELDS = ["title", "slug", ...BODY_FIELDS, ...SUMMARY_FIELDS, "seo.title", "seo.description"];

const STYLES = `
[data-seo-post-checklist],
div:has(> div > [data-seo-post-checklist]) > h3 { font-size: 13px; }
.seo-checklist-group + .seo-checklist-group { border-top: 1px solid var(--color-kumo-line); padding-top: calc(var(--spacing, 0.25rem) * 2); }
.seo-checklist-section-toggle[aria-expanded="true"] .seo-checklist-section-caret { transform: rotate(90deg); }
`;

function PostChecklist({ collection, entry, editorDraft }: ContentEditorPanelContext) {
	const [sections, setSections] = useState<PostChecklistSection[]>([]);
	const [busy, setBusy] = useState(true);
	const [error, setError] = useState("");
	const [request, setRequest] = useState<{ fields?: Record<string, unknown> }>({});
	const entryId = entry.id;

	useEffect(() => {
		let current = true;
		setBusy(true);
		setError("");
		void post<PostChecklistSection[]>("post-checklist", { collection, entryId, ...request })
			.then((result) => { if (current) setSections(result); })
			.catch((error) => { if (current) setError(error instanceof Error ? error.message : "Could not load the checklist"); })
			.finally(() => { if (current) setBusy(false); });
		return () => { current = false; };
	}, [collection, entryId, request]);

	return (
		<div data-seo-post-checklist="" className="flex flex-col gap-3">
			<style>{STYLES}</style>
			{error && <p role="status" className="text-kumo-danger">{error}</p>}
			{busy && !sections.length && <p role="status" className="text-kumo-subtle">Checking post…</p>}
			{sections.map((section) => <ChecklistSection key={section.title} {...section} />)}
			<Button type="button" size="sm" variant="secondary" className="self-start" loading={busy}
				onClick={() => {
					const draft = editorDraft?.get();
					const fields = draft && Object.fromEntries(CHECKLIST_FIELDS.filter((key) => Object.hasOwn(draft.fields, key))
						.map((key) => [key, draft.fields[key]]));
					setRequest({ fields });
				}}>
				{editorDraft ? "Recheck current draft" : "Recheck saved post"}
			</Button>
		</div>
	);
}

export const contentEditorPanels = [{
	id: "post-seo-checklist",
	title: "SEO checklist",
	component: PostChecklist,
	collections: EDITOR_COLLECTIONS,
	order: -10,
}] satisfies readonly ContentEditorPanelExtension[];
