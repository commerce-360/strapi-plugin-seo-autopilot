import { cost, CostLabel } from "../billing";
import { ActionButton, AddCompetitors, ScoreBadge, SelectTable, Source } from "../ui";
import { Pill } from "../kit";
import { useTableColumns } from "../table-columns";
import { MAX_COMPETITORS, number, show } from "../../lib/format";
import type { Views } from "../../views";
import type { Run } from "../api";

const COLUMNS = ["Domain", "Likelihood", "Shared keywords", "Est. traffic", "Domain rank"];

export function CompetitorRankAction({ busy, run }: { busy: string; run: Run }) {
	return <ActionButton id="competitor_ranks" title="Fetch Treg backlink rank (0–100) in one billed request." busy={busy} run={run}><CostLabel>Fetch domain ranks</CostLabel></ActionButton>;
}

export function SuggestedCompetitors({ data, busy, run, inSetup = false }: { data: Views["competitors"]; busy: string; run: Run; inSetup?: boolean }) {
	const controls = useTableColumns(COLUMNS, { narrow: inSetup });
	const room = MAX_COMPETITORS - data.competitors.length;
	if (room <= 0) return null;

	return (
		<section className={`flex min-w-0 flex-col gap-3 ${inSetup ? "mt-4" : ""}`}>
			<div className="flex flex-wrap items-center justify-between gap-2">
				<h2 className="text-base font-medium text-kumo-default">Suggested competitors</h2>
				<div className="ms-auto flex flex-wrap items-center gap-2">
					{Boolean(data.suggested.length || data.competitors.length) && <CompetitorRankAction busy={busy} run={run} />}
					<ActionButton title={cost.competitors} id="competitor_suggest" busy={busy} run={run}><CostLabel>Suggest</CostLabel></ActionButton>
					{controls.menu}
				</div>
			</div>
			<SelectTable
				empty="No suggested competitors yet."
				columns={COLUMNS}
				columnControls={controls}
				rows={data.suggested.map((item) => {
					const rank = data.ranks[item.domain];
					const traffic = item.traffic === null ? "—" : number(Math.round(item.traffic));
					return {
						key: item.domain,
						cells: [
							item.domain,
							<ScoreBadge score={item.score} title="How likely a competitor, out of 100" />,
							item.shared === null ? <Source>AI</Source> : number(item.shared),
							inSetup && item.traffic !== null ? <Pill tone="blue">{traffic}</Pill> : traffic,
							inSetup && rank != null ? <Pill tone="purple">{show(rank)}</Pill> : show(rank),
						],
						sort: [item.domain, item.score, item.shared, item.traffic, rank],
					};
				})}
				actions={(domains, clear) => <AddCompetitors domains={domains} room={room} busy={busy} run={run} done={clear} />}
			/>
		</section>
	);
}
