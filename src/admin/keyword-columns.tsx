import type { ReactNode } from "react";
import { compact, percent, position } from "../lib/format";
import type { KeywordRow } from "../lib/keywords";
import { KeywordLabel } from "./keyword-status";
import { Delta, Pill } from "./kit";
import { Source } from "./ui";

export const KEYWORD_COLUMNS = ["Keyword", "Volume", "Difficulty", "Position", "Change", "Clicks", "Impressions", "CTR", "AI Overview", "Source"];

export const keywordCtr = (row: KeywordRow) => (row.clicks !== null && row.impressions ? row.clicks / row.impressions : null);

export const keywordAiLabel = (row: KeywordRow) =>
	row.citedIn.includes("ai_overview") ? "Yes" : row.features.includes("ai_overview") ? "Shown" : row.features.length ? "No" : "—";

export function keywordCells(row: KeywordRow, keyword: ReactNode = row.keyword) {
	const ctr = keywordCtr(row);
	const ai = keywordAiLabel(row);
	return [
		<KeywordLabel keyword={row.keyword}>{keyword}</KeywordLabel>,
		row.volume === null ? "—" : compact(row.volume),
		row.difficulty ?? "—",
		<strong>{position(row.position)}</strong>,
		<Delta value={row.change} unit="" digits={1} />,
		row.clicks === null ? "—" : compact(row.clicks),
		row.impressions === null ? "—" : compact(row.impressions),
		ctr === null ? "—" : percent(ctr),
		ai === "Yes" ? <Pill tone="green">Yes</Pill> : ai === "—" ? "—" : <Pill tone="gray">{ai === "Shown" ? "Not us" : "No"}</Pill>,
		<Source>{row.source === "gsc" ? "GSC" : "Treg"}</Source>,
	];
}
