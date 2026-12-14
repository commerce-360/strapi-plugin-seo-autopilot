import { Banner, Button } from "@cloudflare/kumo";
import { useState } from "react";
import { number } from "../../lib/format";
import { Card, Note } from "../ui";
import type { RenderResearch } from "./research-history-types";
import { useResearchArchive } from "./research-history-utils";

export function ResearchHistory({ renderResearch }: { renderResearch: RenderResearch }) {
	const [selected, setSelected] = useState("");
	const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
	const cursor = cursors.at(-1);

	if (selected) {
		return (
			<>
				<div><Button variant="secondary" onClick={() => setSelected("")}>Back to research history</Button></div>
				<SavedResult key={selected} id={selected} renderResearch={renderResearch} />
			</>
		);
	}

	return (
		<HistoryPage
			key={cursor ?? ""}
			cursor={cursor}
			onSelect={setSelected}
			onOlder={(next) => setCursors((previous) => [...previous, next])}
			onNewer={cursors.length > 1 ? () => setCursors((previous) => previous.slice(0, -1)) : undefined}
		/>
	);
}

function HistoryPage({ cursor, onSelect, onOlder, onNewer }: {
	cursor?: string;
	onSelect: (id: string) => void;
	onOlder: (cursor: string) => void;
	onNewer?: () => void;
}) {
	const { data, error, retry } = useResearchArchive("researchHistory", "cursor", cursor);
	const next = data?.cursor;
	return (
		<Card title="Research history">
			{error ? <HistoryError error={error} retry={retry} /> : !data ? (
				<p role="status">Loading research history…</p>
			) : data.items.length ? (
				<ul className="divide-y divide-kumo-line">
					{data.items.map(({ id, data: run }) => (
						<li key={id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
							<Button size="sm" variant="secondary" className="max-w-full whitespace-normal break-all text-start" onClick={() => onSelect(id)}>
								{run.seed}
							</Button>
							<span className="text-sm text-kumo-subtle">
								{run.source === "competitor" ? "Competitor" : "Keyword"} · {number(run.keywordCount)} ideas ·{" "}
								<time dateTime={run.createdAt}>{new Date(run.createdAt).toLocaleString()}</time>
							</span>
						</li>
					))}
				</ul>
			) : <Note>{cursor ? "No older searches." : "Completed keyword searches will appear here."}</Note>}
			{(onNewer || next) && (
				<div className="sa-toolbar">
					{onNewer && <Button size="sm" variant="secondary" onClick={onNewer}>Newer searches</Button>}
					{next && <Button size="sm" variant="secondary" onClick={() => onOlder(next)}>Older searches</Button>}
				</div>
			)}
		</Card>
	);
}

function SavedResult({ id, renderResearch }: { id: string; renderResearch: RenderResearch }) {
	const { data, error, retry } = useResearchArchive("savedResearch", "researchId", id);
	if (error) return <HistoryError error={error} retry={retry} />;
	if (data === undefined) return <p role="status">Loading saved research…</p>;
	if (!data) return <Note>This saved search could not be found.</Note>;

	const { seed, source, createdAt } = data.research.data;
	return (
		<>
			<Card title={seed}>
				<Note>
					{source === "competitor" ? "Competitor research" : "Keyword research"} ·{" "}
					<time dateTime={createdAt}>{new Date(createdAt).toLocaleString()}</time>
				</Note>
			</Card>
			{renderResearch(data)}
		</>
	);
}

function HistoryError({ error, retry }: { error: string; retry: () => void }) {
	return (
		<div className="sa-stack">
			<Banner variant="error">{error}</Banner>
			<div><Button variant="secondary" onClick={retry}>Retry</Button></div>
		</div>
	);
}
