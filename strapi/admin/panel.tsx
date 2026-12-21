import Tools from "./tools";
import { useState } from "react";

import type { PostChecklistSection } from "../../src/ui/post-checklist-types";
import { request } from "./client";

export default function Panel({
	tools,
	site,
	collection,
	entryId,
}: {
	tools?: boolean;
	site: string;
	collection: string;
	entryId: string;
}) {
	const [text, setText] = useState("");
	const [checks, setChecks] = useState<PostChecklistSection[]>([]);
	const [proposal, setProposal] = useState("");

	async function check() {
		setChecks([]);
		setProposal("");
		setText("Checking saved content…");
		try {
			const data = await request<{
				checks: PostChecklistSection[];
				proposal?: { metaDescription: string; missing: { heading: string }[] };
			}>("checklist", { collection, entryId }, site);
			setChecks(data.checks);
			if (data.proposal)
				setProposal(
					[data.proposal.metaDescription, ...data.proposal.missing.map((m) => m.heading)].join("\n"),
				);
			setText("Saved content · " + site);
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
			{tools && (
				<Tools
					{...{ site, collection, entryId }}
					show={(rows) => {
						setText("");
						setChecks(rows);
					}}
				/>
			)}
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
