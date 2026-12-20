import { useState } from "react";
import { useRBAC } from "@strapi/strapi/admin";
import type { PostChecklistSection } from "../../src/ui/post-checklist-types";
import { permissions, request, type Site } from "./client";

export default function Panel({ uid, id }: { uid: string; id: string }) {
	const { allowedActions } = useRBAC(permissions);
	const [text, setText] = useState("");
	const [checks, setChecks] = useState<PostChecklistSection[]>([]);
	const [proposal, setProposal] = useState("");
	if (!allowedActions.canManage) return null;
	async function check() {
		setChecks([]);
		setProposal("");
		setText("Checking saved content…");
		try {
			const sites = await request<Site[]>("sites");
			for (const site of sites) {
				for (const c of site.collections.filter((c) => c.uid === uid)) {
					try {
						const data = await request<{
							checks: PostChecklistSection[];
							proposal?: { metaDescription: string; missing: { heading: string }[] };
						}>("checklist", { collection: c.alias, entryId: id }, site.id);
						setChecks(data.checks);
						if (data.proposal)
							setProposal(
								[data.proposal.metaDescription, ...data.proposal.missing.map((m) => m.heading)].join("\n"),
							);
						setText("Saved content · " + site.id);
						return;
					} catch {
						/* A shared type can belong to a different configured site. */
					}
				}
			}
			setText("No matching site or readable saved entry.");
		} catch {
			setText("Could not load the SEO checklist.");
		}
	}
	return (
		<div style={{ fontSize: 14, lineHeight: 1.5 }}>
			<button
				type="button"
				style={{ padding: 8, border: "1px solid currentColor", borderRadius: 5, cursor: "pointer" }}
				onClick={check}
			>
				Check saved content
			</button>
			<p role="status">{text}</p>
			{checks.map(({ title, rows }) => (
				<details key={title}>
					<summary>{title}</summary>
					{rows.map((row) => (
						<p key={row.label} style={{ paddingBlock: 4 }}>
							<b>
								{row.label} · {row.status}
							</b>{" "}
							{row.detail}
						</p>
					))}
				</details>
			))}
			{proposal && (
				<details>
					<summary>Refresh proposal</summary>
					<p style={{ whiteSpace: "pre-line" }}>{proposal}</p>
				</details>
			)}
		</div>
	);
}
