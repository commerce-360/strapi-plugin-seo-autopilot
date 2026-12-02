import { Badge, Banner, Button, Loader, Table, Tooltip } from "@cloudflare/kumo";
import { ArrowsClockwiseIcon, GearIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { compact, number } from "../lib/format";
import type { Action } from "../lib/rules";
import { contentHref, openWriter, pageHref, useBacklinksNav, type Run } from "./api";

const NAV = [
	["dashboard", "Overview"],
	["opportunities", "Opportunities"],
	["keywords", "Keywords"],
	["competitors", "Competitors"],
	["visibility", "AI visibility"],
	["backlinks", "Backlinks"],
	["audit", "Audit"],
	["writer", "Writer"],
	["queue", "Queue"],
	["performance", "Performance"],
] as const;

/**
 * The page fills the admin's main area (cancelling its 24px padding), so the bar stays put and only
 * what is below it scrolls. Plain CSS because the admin stylesheet only holds the classes the admin uses.
 */
export const FRAME = `
.seo-page { display: flex; min-width: 0; flex-direction: column; height: calc(100% + 48px); margin: -24px; }
.seo-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 24px; }
.seo-bar { display: flex; min-width: 0; flex-shrink: 0; align-items: center; gap: 16px; padding: 12px 24px; border-bottom: 1px solid var(--color-kumo-line); }
/* The menu takes what the buttons leave and scrolls sideways, without a scrollbar. */
.seo-bar nav { display: flex; flex: 1; width: 0; min-width: 0; gap: 4px; overflow-x: auto; scrollbar-width: none; }
.seo-bar nav::-webkit-scrollbar { display: none; }
.seo-bar nav a { flex-shrink: 0; }
.seo-bar-end { display: flex; flex-shrink: 0; align-items: center; gap: 8px; }
/* Links and buttons in the bar share one height and text size. */
.seo-bar a, .seo-bar button { display: inline-flex; align-items: center; height: 32px; font-size: 14px; white-space: nowrap; }
`;

/** Changes page without reloading the admin: its router watches history.pushState. */
function visit(event: MouseEvent<HTMLAnchorElement>) {
	if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
	event.preventDefault();
	window.history.pushState({}, "", event.currentTarget.href);
}

/** Links to every page of the plugin; the current page's buttons and Settings sit at the far end. */
export function Bar({ actions }: { actions?: ReactNode }) {
	const path = window.location.pathname.replace(/\/+$/, "");
	const backlinks = useBacklinksNav();
	const menu = useRef<HTMLElement>(null);
	// The current page may sit outside the visible part of the menu.
	useEffect(() => {
		menu.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
	}, [path, backlinks]);
	const link = (page: string, label: string, content: ReactNode) => {
		const current = path.endsWith(`/${page}`);
		return (
			<a
				key={page}
				href={pageHref(page)}
				className={`rounded-lg px-3 text-sm ${current ? "bg-kumo-tint font-medium text-kumo-link" : "text-kumo-default"}`}
				aria-label={label}
				title={content === label ? undefined : label}
				aria-current={current ? "page" : undefined}
				onClick={visit}
			>
				{content}
			</a>
		);
	};
	return (
		<header className="seo-bar">
			<style>{FRAME}</style>
			<nav ref={menu} aria-label="SEO Autopilot">
				{NAV.filter(([page]) => page !== "backlinks" || backlinks).map(([page, label]) => link(page, label, label))}
			</nav>
			<div className="seo-bar-end">
				{actions}
				{link("settings", "Settings", <GearIcon size={18} />)}
			</div>
		</header>
	);
}

/** A page button in the top bar: one icon and one verb. `title` says the rest. */
export function BarButton({ title, loading, disabled, onClick, children }: {
	title: string;
	loading: boolean;
	disabled: boolean;
	onClick: () => void;
	children: string;
}) {
	return (
		<Button size="sm" variant="secondary" icon={ArrowsClockwiseIcon} title={title} loading={loading} disabled={disabled} onClick={onClick}>
			{children}
		</Button>
	);
}

export function Page<T>({ subtitle, actions, data, error, children }: {
	subtitle?: string;
	actions?: ReactNode;
	data: T | undefined;
	error: string;
	children: (data: T) => ReactNode;
}) {
	return (
		<div className="seo-page">
			<Bar actions={actions} />
			<div className="seo-scroll">
				<div className="flex w-full flex-col gap-6">
					{subtitle && <Note>{subtitle}</Note>}
					{error && <Banner variant="error">{error}</Banner>}
					{data ? children(data) : !error && <Loader aria-label="Loading" />}
				</div>
			</div>
		</div>
	);
}

export function Card({ title, children }: { title?: string; children: ReactNode }) {
	return (
		<section className="flex min-w-0 flex-col gap-4 rounded-lg border border-kumo-line p-4">
			{title && <h2 className="text-base font-medium text-kumo-default">{title}</h2>}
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
		<div className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-kumo-line">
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

export function DataTable({ columns, rows, empty }: {
	columns: string[];
	rows: { key: string; cells: ReactNode[] }[];
	empty: string;
}) {
	if (!rows.length) return <Empty>{empty}</Empty>;
	return (
		<div className="w-full overflow-x-auto">
			<Table>
				<Table.Header>
					<Table.Row>
						{columns.map((column) => (
							<Table.Head key={column}>{column}</Table.Head>
						))}
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{rows.map((row) => (
						<Table.Row key={row.key}>
							{row.cells.map((cell, i) => (
								<Table.Cell key={columns[i]}>{cell}</Table.Cell>
							))}
						</Table.Row>
					))}
				</Table.Body>
			</Table>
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
export function ScoreKeywords({ keywords, busy, run }: { keywords: string[]; busy: string; run: Run }) {
	if (!keywords.length) return null;
	const batch = keywords.slice(0, 100);
	return (
		<ActionButton id="keywords_rate" busy={busy} run={(id) => run(id, { values: { keywords: batch.join("\n") } })}>
			Score {batch.length} keyword{batch.length === 1 ? "" : "s"} (billed)
		</ActionButton>
	);
}

/** A small button bound to one action; it spins while that action runs. */
export function ActionButton({ id, value = "", busy, run, children, primary, size }: {
	id: string;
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

/** Where a number comes from: GSC is measured, DFS is DataForSEO's estimate, AI is the model's reading. */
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

/** A long table shown a hundred rows at a time. */
export function PagedTable({ rows, size = 100, ...table }: Parameters<typeof DataTable>[0] & { size?: number }) {
	const [shown, setShown] = useState(size);
	return (
		<>
			<DataTable {...table} rows={rows.slice(0, shown)} />
			{rows.length > shown && (
				<div className="flex flex-wrap items-center gap-3">
					<Button size="sm" variant="secondary" onClick={() => setShown(shown + size)}>
						Show more
					</Button>
					<Note>
						{number(shown)} of {number(rows.length)}
					</Note>
				</div>
			)}
		</>
	);
}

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
export function SelectTable({ columns, rows, empty, size = 100, actions }: {
	columns: string[];
	rows: { key: string; label?: string; cells: ReactNode[]; sort?: (SortValue | undefined)[] }[];
	empty: string;
	size?: number;
	actions: (keys: string[], clear: () => void) => ReactNode;
}) {
	const [shown, setShown] = useState(size);
	const [ticked, setTicked] = useState<string[]>([]);
	const [order, setOrder] = useState<{ column: string; down: boolean } | null>(null);
	if (!rows.length) return <Empty>{empty}</Empty>;
	// By name, so a column that appears or goes does not move the sort to another.
	const by = order ? columns.indexOf(order.column) : -1;
	const sorted = order && by >= 0 ? [...rows].sort((a, b) => compare(a.sort?.[by], b.sort?.[by], order.down)) : rows;
	const visible = sorted.slice(0, shown);
	// Rows leave the table once acted on, so only keys still listed count.
	const selected = rows.filter((row) => ticked.includes(row.key)).map((row) => row.key);
	const all = visible.every((row) => selected.includes(row.key));
	const next = (column: string) =>
		setOrder(order?.column !== column ? { column, down: true } : order.down ? { column, down: false } : null);
	return (
		<>
			<div className="w-full overflow-x-auto">
				<Table>
					<Table.Header>
						<Table.Row>
							<Table.CheckHead
								label="Select all"
								checked={all}
								indeterminate={!all && selected.length > 0}
								onCheckedChange={() => setTicked(all ? [] : visible.map((row) => row.key))}
							/>
							{columns.map((column, i) => {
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
								{row.cells.map((cell, i) => (
									<Table.Cell key={columns[i]}>{cell}</Table.Cell>
								))}
							</Table.Row>
						))}
					</Table.Body>
				</Table>
			</div>
			{rows.length > shown && (
				<div className="flex flex-wrap items-center gap-3">
					<Button size="sm" variant="secondary" onClick={() => setShown(shown + size)}>Show more</Button>
					<Note>{number(shown)} of {number(rows.length)}</Note>
				</div>
			)}
			{selected.length > 0 && <div className="flex flex-wrap items-center gap-3">{actions(selected, () => setTicked([]))}</div>}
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

