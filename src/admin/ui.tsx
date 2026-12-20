import { currentSite } from "../../strapi/admin/client";
import { cost, CostLabel } from "./billing";
import { Badge, Banner, Button, Loader, Table, Tooltip } from "@cloudflare/kumo";
import { ArrowsClockwiseIcon } from "@phosphor-icons/react";
import { useState, type ReactNode } from "react";
import { compact, number } from "../lib/format";
import type { Action } from "../lib/rules";
import { contentHref, openWriter, pageHref, type Run } from "./api";
import { KeywordStatusProvider } from "./keyword-status";
import { PageSkeleton } from "./kit";
import { Bar, PageTools, visit } from "./navigation";
import { useTableColumns } from "./table-columns";
import { TablePagination, useTablePagination } from "./table-pagination";
import type { TableSelection } from "./table-selection";

export { Bar, FRAME, PageShortcut, PageTools } from "./navigation";

/** A button in the page header: one icon and one verb. `title` says the rest. */
export function BarButton({ title, loading, disabled, onClick, children }: {
	title: string;
	loading: boolean;
	disabled: boolean;
	onClick: () => void;
	children: ReactNode;
}) {
	return (
		<Button size="sm" variant="secondary" icon={ArrowsClockwiseIcon} title={title} loading={loading} disabled={disabled} onClick={onClick}>
			{children}
		</Button>
	);
}

export function Page<T>({ subtitle, links, afterSection, actions, range, data, error, className, sectionMenu, children }: {
	subtitle?: ReactNode;
	links?: ReactNode;
	afterSection?: ReactNode;
	className? :string,
	sectionMenu?: ReactNode;
	actions?: ReactNode;
	/** Shows the shared Compare switch in the page header. */
	range?: boolean;
	data: T | undefined;
	error: string;
	children: (data: T) => ReactNode;
}) {
	const content = (
		<div className="flex w-full flex-col gap-6">
			{currentSite().auditOnly ? afterSection : <PageTools links={links} afterSection={afterSection} actions={actions} range={range} subtitle={subtitle} />}
			{error && <Banner variant="error">{error}</Banner>}
			{data ? (currentSite().auditOnly ? children(data) : <KeywordStatusProvider>{children(data)}</KeywordStatusProvider>) : !error && <PageSkeleton />}
		</div>
	);
	return (
		<div className={`seo-page ${className}`}>
			<Bar />
			<div className="seo-scroll">
				{sectionMenu}
				{sectionMenu ? <div className="seo-section-content">{content}</div> : content}
			</div>
		</div>
	);
}

export function Card({ title, action, children }: { title?: string; action?: ReactNode; children: ReactNode }) {
	const heading = title && <h2 className="text-base font-medium text-kumo-default">{title}</h2>;
	return (
		<section className="sa-card flex min-w-0 flex-col gap-4 rounded-lg border border-kumo-line p-4">
			{action ? <header>{heading}<div className="ml-auto shrink-0">{action}</div></header> : heading}
			{children}
		</section>
	);
}

export function Stat({ label, value, change, side, note, chart }: {
	label: string;
	value: ReactNode;
	/** Sits to the right of the value, on the same baseline. */
	change?: ReactNode;
	/** A second, smaller figure at the far end of the value's line. */
	side?: ReactNode;
	note?: ReactNode;
	/** Drawn edge to edge along the bottom, level across a row of boxes. */
	chart?: ReactNode;
}) {
	return (
		<div className="sa-card sa-stat flex min-w-0 flex-col overflow-hidden rounded-lg border border-kumo-line">
			<div className="p-4">
				<div className="text-sm text-kumo-subtle">{label}</div>
				<div className="mt-1 flex items-baseline gap-2">
					{/* The change wraps under the value in a narrow box; the side figure stays on the value's line. */}
					<div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-2">
						<span className="text-2xl font-semibold text-kumo-default">{value}</span>
						{change && <span className="text-sm">{change}</span>}
					</div>
					{side && <span className="shrink-0">{side}</span>}
				</div>
				{note && <div className="mt-1 text-xs text-kumo-subtle">{note}</div>}
			</div>
			{chart && <div className="mt-auto">{chart}</div>}
		</div>
	);
}

export const Hint = ({ text, children }: { text: string; children: ReactNode }) => (
	<Tooltip content={text} delay={100} render={<span tabIndex={0} />}>
		{children}
	</Tooltip>
);

/** A number, shortened when large; the tooltip then has the exact one. */
export function Count({ value, prefix = "", from }: { value: number; prefix?: string; from?: number }) {
	const short = compact(value, from);
	const exact = number(value);
	return short === exact ? <>{prefix + exact}</> : <Hint text={prefix + exact}>{prefix + short}</Hint>;
}

export const Empty = ({ children }: { children: ReactNode }) => (
	<p className="py-6 text-center text-sm text-kumo-subtle">{children}</p>
);

export const Note = ({ children }: { children: ReactNode }) => <p className="text-sm text-kumo-subtle">{children}</p>;

export function DataTable({ columns, rows, empty, columnControls, size, narrow }: {
	columns: string[];
	rows: { key: string; cells: ReactNode[] }[];
	empty: string;
	columnControls?: ReturnType<typeof useTableColumns>;
	size?: number;
	narrow?: boolean;
}) {
	const ownControls = useTableColumns(columns, { narrow });
	const { visible, menu } = columnControls ?? ownControls;
	const { page, total, start, end, setPage } = useTablePagination(rows.length, size);
	if (!rows.length) return <Empty>{empty}</Empty>;
	return (
		<div className="flex min-w-0 flex-col gap-2">
			{!columnControls && menu && <div className="flex justify-end">{menu}</div>}
			{visible.length ? (
				<div className="w-full overflow-x-auto">
					<Table>
						<Table.Header>
							<Table.Row>
								{visible.map(({ label }) => (
									<Table.Head key={label}>{label}</Table.Head>
								))}
							</Table.Row>
						</Table.Header>
						<Table.Body>
							{rows.slice(start, end).map((row) => (
								<Table.Row key={row.key}>
									{visible.map(({ label, index }) => (
										<Table.Cell key={label}>{row.cells[index]}</Table.Cell>
									))}
								</Table.Row>
							))}
						</Table.Body>
					</Table>
				</div>
			) : <Empty>Show a column to see the table.</Empty>}
			<TablePagination page={page} total={total} setPage={setPage} />
		</div>
	);
}

/** A 0 to 100 judgement: green from 67, orange from 34, gray below. */
export function ScoreBadge({ score, title }: { score: number | null | undefined; title: string }) {
	if (score === null || score === undefined) return <span title="Not rated yet">—</span>;
	const background = score >= 67 ? "#15803d" : score >= 34 ? "#c2410c" : "#6b7280";
	return (
		<span
			title={title}
			style={{ display: "inline-block", minWidth: 36, padding: "2px 8px", borderRadius: 999, textAlign: "center", fontSize: 12, fontWeight: 600, color: "#fff", background }}
		>
			{score}
		</span>
	);
}

/** Rates the next batch of keywords that have no relevance score. */
export function ScoreKeywords({ keywords, busy, run, compact = false }: { keywords: string[]; busy: string; run: Run; compact?: boolean }) {
	if (!keywords.length) return null;
	const batch = keywords.slice(0, 100);
	const label = `Score ${batch.length} keyword${batch.length === 1 ? "" : "s"}`;
	const title = compact ? `${label} for relevance to your site using AI. ${cost.ai}` : cost.ai;
	return (
		<ActionButton title={title} id="keywords_rate" busy={busy} run={(id) => run(id, { values: { keywords: batch.join("\n") } })}>
			<CostLabel>{compact ? "Score" : label}</CostLabel>
		</ActionButton>
	);
}

/** A small button bound to one action; it spins while that action runs. */
export function ActionButton({ title, id, value = "", busy, run, children, primary, size }: {
	id: string;
	title?: string;
	value?: string;
	busy: string;
	run: (id: string, options: { value: string }) => unknown;
	children: ReactNode;
	primary?: boolean;
	/** Defaults to the large size for a primary button, small for the rest. */
	size?: "sm" | "base";
}) {
	return (
		<Button
			title={title}
			size={size ?? (primary ? "base" : "sm")}
			variant={primary ? "primary" : "secondary"}
			loading={busy === `${id}:${value}`}
			disabled={Boolean(busy)}
			onClick={() => void run(id, { value })}
		>
			{children}
		</Button>
	);
}

export function TaskNote({ label, status }: { label: string; status?: { at: string; ok: boolean; message: string } }) {
	if (!status) return null;
	return (
		<p className={`text-sm ${status.ok ? "text-kumo-subtle" : "text-kumo-danger"}`}>
			{label}, {status.at.slice(0, 16).replace("T", " ")} UTC: {status.message}
		</p>
	);
}

export const TextLink = ({ href, children }: { href: string; children: ReactNode }) => (
	<a className="text-sm font-medium text-kumo-link hover:underline" href={href}>
		{children}
	</a>
);

/** A link to another page of the plugin, without reloading the admin. */
export function PageLink({ page, children }: { page: string; children: ReactNode }) {
	return (
		<a className="text-sm font-medium text-kumo-link hover:underline" href={pageHref(page)} onClick={visit}>
			{children}
		</a>
	);
}

/** Source labels identify measured Search Console data, Treg estimates and AI analysis. */
export const Source = ({ children }: { children: ReactNode }) => <Badge variant="secondary">{children}</Badge>;

/** The buttons and links of one suggestion. */
export function Actions({ actions, busy, run }: { actions: Action[]; busy: string; run: Run }) {
	return (
		<div className="flex flex-wrap items-center gap-3">
			{actions.map((action) => {
				if (action.type === "writer") {
					return (
						<Button key={action.label} size="sm" variant="secondary" onClick={() => openWriter(action)}>
							{action.label}
						</Button>
					);
				}
				if (action.type === "run") {
					return (
						<ActionButton key={action.label} id={action.id} value={action.value} busy={busy} run={run}>
							{action.label}
						</ActionButton>
					);
				}
				if (action.type === "page") {
					return (
						<PageLink key={action.label} page={action.page}>
							{action.label}
						</PageLink>
					);
				}
				const href = action.type === "entry" ? contentHref(action.collection, action.entryId) : action.url;
				// Addresses can come from other sites, so only web and admin links are followed.
				return /^(https?:\/\/|\/)/.test(href) ? (
					<TextLink key={action.label} href={href}>
						{action.label}
					</TextLink>
				) : null;
			})}
		</div>
	);
}

export { DataTable as PagedTable };

type SortValue = number | string | null;

/** Empty values stay last whichever way the column is sorted. */
function compare(a: SortValue | undefined, b: SortValue | undefined, down: boolean): number {
	const missing = Number(a === null || a === undefined) - Number(b === null || b === undefined);
	if (missing || a === null || a === undefined || b === null || b === undefined) return missing;
	const order = typeof a === "string" || typeof b === "string" ? String(a).localeCompare(String(b)) : a - b;
	return down ? -order : order;
}

/**
 * A table with a checkbox column. Its buttons appear under it once at least one row is ticked;
 * `clear` unticks everything. A column sorts when rows give it a `sort` value: a header cycles
 * through largest first, smallest first and the given order.
 */
export function SelectTable({ columns, rows, empty, size, actions, columnControls, selection, narrow }: {
	columns: string[];
	rows: { key: string; label?: string; cells: ReactNode[]; sort?: (SortValue | undefined)[] }[];
	empty: string;
	size?: number;
	columnControls?: ReturnType<typeof useTableColumns>;
	actions?: (keys: string[], clear: () => void) => ReactNode;
	selection?: TableSelection;
	narrow?: boolean;
}) {
	const [internalKeys, setInternalKeys] = useState<string[]>([]);
	const ticked = selection?.keys ?? internalKeys;
	const setTicked = selection?.onChange ?? setInternalKeys;
	const [order, setOrder] = useState<{ column: string; down: boolean } | null>(null);
	const ownControls = useTableColumns(columns, { narrow });
	const { visible: visibleColumns, menu } = columnControls ?? ownControls;
	const { page, total, start, end, setPage } = useTablePagination(rows.length, size);
	if (!rows.length) return <Empty>{empty}</Empty>;
	// By name, so a column that appears or goes does not move the sort to another.
	const by = visibleColumns.find(({ label }) => label === order?.column)?.index ?? -1;
	const sorted = order && by >= 0 ? [...rows].sort((a, b) => compare(a.sort?.[by], b.sort?.[by], order.down)) : rows;
	const visible = sorted.slice(start, end);
	// Rows leave the table once acted on, so only keys still listed count.
	const selected = rows.filter((row) => ticked.includes(row.key)).map((row) => row.key);
	const visibleKeys = visible.map((row) => row.key);
	const all = visibleKeys.every((key) => selected.includes(key));
	const some = visibleKeys.some((key) => selected.includes(key));
	const next = (column: string) => {
		setOrder(order?.column !== column ? { column, down: true } : order.down ? { column, down: false } : null);
		setPage(1);
	};
	return (
		<>
			{!columnControls && menu && <div className="flex justify-end">{menu}</div>}
			<div className="w-full overflow-x-auto">
				<Table>
					<Table.Header>
						<Table.Row>
							<Table.CheckHead
								label="Select all rows on this page"
								checked={all}
								indeterminate={!all && some}
								onCheckedChange={() => setTicked(all
									? selected.filter((key) => !visibleKeys.includes(key))
									: [...new Set([...selected, ...visibleKeys])])}
							/>
							{visibleColumns.map(({ label: column, index: i }) => {
								const sortable = rows.some((row) => row.sort?.[i] !== undefined && row.sort[i] !== null);
								const active = order?.column === column;
								return (
									<Table.Head key={column} aria-sort={active ? (order.down ? "descending" : "ascending") : undefined}>
										{sortable ? (
											<button type="button" className="inline-flex items-center gap-1 whitespace-nowrap font-medium" onClick={() => next(column)}>
												{column}
												<span aria-hidden="true" className="text-kumo-subtle">{active ? (order.down ? "↓" : "↑") : "↕"}</span>
											</button>
										) : (
											column
										)}
									</Table.Head>
								);
							})}
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{visible.map((row) => (
							<Table.Row key={row.key}>
								<Table.CheckCell
									label={`Select ${row.label ?? row.key}`}
									checked={selected.includes(row.key)}
									onCheckedChange={(on) => setTicked(on ? [...selected, row.key] : selected.filter((key) => key !== row.key))}
								/>
								{visibleColumns.map(({ label, index }) => (
									<Table.Cell key={label}>{row.cells[index]}</Table.Cell>
								))}
							</Table.Row>
						))}
					</Table.Body>
				</Table>
			</div>
			<TablePagination page={page} total={total} setPage={setPage} />
			{actions && selected.length > 0 && <div className="flex flex-wrap items-center gap-3">{actions(selected, () => setTicked([]))}</div>}
		</>
	);
}

/** Adds the ticked competitor suggestions, as long as they fit under the limit. */
export function AddCompetitors({ domains, room, busy, run, done }: {
	domains: string[];
	room: number;
	busy: string;
	run: Run;
	done: () => void;
}) {
	const add = async () => {
		const result = await run("competitor_add", { values: { domains: domains.join("\n") } });
		if (result?.type === "success") done();
	};
	const over = domains.length > room;
	return (
		<>
			<Button variant="primary" loading={busy === "competitor_add:"} disabled={Boolean(busy) || over} onClick={() => void add()}>
				Add {domains.length} competitor{domains.length === 1 ? "" : "s"}
			</Button>
			{over && <Note>Room for {room} more.</Note>}
		</>
	);
}

/** The tab named in the address, so a link can open it. */
export function useHashTab<T extends string>(tabs: readonly { value: T }[]) {
	const [tab, setTab] = useState<string>(() => {
		const hash = window.location.hash.slice(1);
		return tabs.some((t) => t.value === hash) ? hash : tabs[0]!.value;
	});
	return [tab as T, setTab] as const;
}

