import { Banner, Button, Loader, Table, Tooltip } from "@cloudflare/kumo";
import { ArrowsClockwiseIcon, GearIcon } from "@phosphor-icons/react";
import type { MouseEvent, ReactNode } from "react";
import { compact, number } from "../lib/format";
import { pageHref } from "./api";

const NAV = [
	["dashboard", "Overview"],
	["performance", "Performance"],
	["research", "Research"],
	["writer", "Writer"],
	["health", "Site health"],
] as const;

/**
 * The page fills the admin's main area (cancelling its 24px padding), so the bar stays put and only
 * what is below it scrolls. Plain CSS because the admin stylesheet only holds the classes the admin uses.
 */
const FRAME = `
.seo-page { display: flex; flex-direction: column; height: calc(100% + 48px); margin: -24px; }
.seo-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 24px; }
.seo-bar { display: flex; flex-shrink: 0; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 16px; padding: 12px 24px; border-bottom: 1px solid var(--color-kumo-line); }
.seo-bar nav { display: flex; max-width: 100%; gap: 4px; overflow-x: auto; }
.seo-bar-end { display: flex; align-items: center; gap: 8px; margin-inline-start: auto; }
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
			<nav aria-label="SEO Autopilot">{NAV.map(([page, label]) => link(page, label, label))}</nav>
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
export function Count({ value, prefix = "" }: { value: number; prefix?: string }) {
	const short = compact(value);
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

/** A small button bound to one action; it spins while that action runs. */
export function ActionButton({ id, value = "", busy, run, children, primary }: {
	id: string;
	value?: string;
	busy: string;
	run: (id: string, options: { value: string }) => unknown;
	children: ReactNode;
	primary?: boolean;
}) {
	return (
		<Button
			size={primary ? "base" : "sm"}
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
