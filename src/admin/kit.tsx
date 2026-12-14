/**
 * Building blocks of the dashboard pages. Plain CSS with an `sa-` prefix, because the admin
 * stylesheet only holds the utility classes the admin itself uses. Colors are kumo variables, so
 * both themes work.
 */
import { Select, Switch } from "@cloudflare/kumo";
import { ArrowDownIcon, ArrowUpIcon, RedditLogoIcon, GoogleLogoIcon, XLogoIcon, GlobeIcon, XIcon } from "@phosphor-icons/react";
import { useEffect, type ReactNode } from "react";
import { RANGES, setDash, useDash } from "./range";

export const TONES = {
	blue: "#3b82f6",
	purple: "#8b5cf6",
	green: "#16a34a",
	orange: "#f97316",
	red: "#ef4444",
	gray: "#6b7280",
} as const;
export type Tone = keyof typeof TONES;

export const STYLES = `
.sa-stack { display: flex; min-width: 0; flex-direction: column; gap: 16px; }
.sa-grid4 { display: grid; gap: 16px; grid-template-columns: repeat(4, minmax(0, 1fr)); }
.sa-split { display: grid; gap: 16px; grid-template-columns: minmax(0, 65fr) minmax(0, 35fr); }
.sa-trio { display: grid; gap: 16px; grid-template-columns: repeat(3, minmax(0, 1fr)); }
.sa-duo { display: grid; gap: 16px; grid-template-columns: repeat(2, minmax(0, 1fr)); }
@media (max-width: 1100px) { .sa-grid4 { grid-template-columns: repeat(2, minmax(0, 1fr)); } .sa-trio { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 900px) { .sa-split, .sa-duo { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 560px) { .sa-grid4 { grid-template-columns: minmax(0, 1fr); } }
.sa-card { display: flex; min-width: 0; flex-direction: column; gap: 12px; padding: 16px; border: 1px solid var(--color-kumo-line); border-radius: 16px; background: var(--color-kumo-base); }
.sa-card > header { display: flex; align-items: center; gap: 10px; }
.sa-card > header h2 { flex: 1; min-width: 0; margin: 0; font-size: 13px; font-weight: 600; color: var(--text-color-kumo-default); }
.sa-kpi, .sa-stat { padding: 0; overflow: hidden; gap: 0; }
.sa-kpi-compact { align-self: start; padding-bottom: 16px; }
.sa-kpi-top { display: flex; gap: 12px; padding: 16px 16px 0; }
.sa-kpi-label { font-size: 13px; color: var(--text-color-kumo-subtle); }
.sa-kpi-value { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 8px; }
.sa-kpi-value strong { font-size: 28px; line-height: 1.2; font-weight: 600; color: var(--text-color-kumo-default); }
.sa-kpi-note { padding: 4px 16px 0; font-size: 12px; color: var(--text-color-kumo-subtle); }
.sa-kpi-chart { margin-top: auto; padding-top: 8px; }
.sa-icon { display: grid; flex-shrink: 0; place-items: center; width: 30px; height: 28px; border-radius: 8px; color: var(--tone); background: color-mix(in srgb, var(--tone) 14%, transparent); }
.sa-pill { display: inline-flex; align-items: center; gap: 4px; padding: 2px 10px; border-radius: 999px; font-size: 12px; font-weight: 500; white-space: nowrap; color: var(--tone); background: color-mix(in srgb, var(--tone) 14%, transparent); }
.sa-delta { display: inline-flex; align-items: center; gap: 2px; font-size: 13px; font-weight: 500; white-space: nowrap; }
.sa-muted { color: var(--text-color-kumo-subtle); font-size: 13px; }
.sa-list { display: flex; flex-direction: column; margin: 0; padding: 0; list-style: none; }
.sa-list > li { display: flex; align-items: flex-start; gap: 12px; padding: 12px 0; border-top: 1px solid var(--color-kumo-line); }
.sa-list > li:first-child { border-top: 0; padding-top: 0; }
.sa-list > li > .sa-grow { flex: 1; min-width: 0; }
.sa-title { font-size: 13px; font-weight: 500; color: var(--text-color-kumo-default); }
.sa-clamp { display: -webkit-box; overflow: hidden; -webkit-line-clamp: 3; -webkit-box-orient: vertical; font-size: 13px; color: var(--text-color-kumo-default); }
.sa-banner { display: flex; align-items: center; gap: 10px; padding: 12px; border-radius: 12px; font-size: 13px; color: var(--text-color-kumo-default); background: color-mix(in srgb, var(--tone) 12%, transparent); }
.sa-banner > span:first-child { flex: 1; }
.sa-bar { height: 10px; border-radius: 999px; background: var(--color-kumo-tint); overflow: hidden; }
.sa-bar > i { display: block; height: 100%; border-radius: 999px; }
.sa-num { text-align: right; font-variant-numeric: tabular-nums; }
.sa-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.sa-toolbar > .sa-grow { flex: 1; min-width: 180px; }
.sa-row-click { cursor: pointer; }
.sa-row-click:hover td { background: var(--color-kumo-tint); }
.sa-link { padding: 0; border: 0; background: none; color: var(--text-color-kumo-link); font: inherit; font-weight: 500; text-align: left; cursor: pointer; }
.sa-link:hover { text-decoration: underline; }
.sa-skel { border-radius: 8px; background: var(--color-kumo-tint); animation: sa-pulse 1.4s ease-in-out infinite; }
@keyframes sa-pulse { 50% { opacity: .5; } }
.sa-backdrop { position: fixed; inset: 0; z-index: 40; background: rgba(0, 0, 0, .3); }
.sa-drawer { position: fixed; top: 0; right: 0; bottom: 0; z-index: 41; display: flex; width: min(520px, 100vw); flex-direction: column; gap: 16px; padding: 20px; overflow-y: auto; border-left: 1px solid var(--color-kumo-line); background: var(--color-kumo-base); }
.sa-drawer > header { display: flex; align-items: flex-start; gap: 12px; }
.sa-drawer > header > div { flex: 1; min-width: 0; }
.sa-drawer h2 { margin: 0; font-size: 13px; font-weight: 600; overflow-wrap: anywhere; color: var(--text-color-kumo-default); }
.sa-close { display: grid; place-items: center; width: 32px; height: 32px; border: 0; border-radius: 8px; background: none; color: var(--text-color-kumo-subtle); cursor: pointer; }
.sa-close:hover { background: var(--color-kumo-tint); }
.sa-facts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin: 0; }
.sa-facts dt { font-size: 12px; color: var(--text-color-kumo-subtle); }
.sa-facts dd { margin: 0; font-size: 13px; font-weight: 600; color: var(--text-color-kumo-default); overflow-wrap: anywhere; }
.sa-check { display: flex; gap: 8px; align-items: flex-start; font-size: 13px; }
.sa-mark { color: var(--text-color-kumo-body); background: color-mix(in srgb, var(--tone) 28%, transparent); border-radius: 3px; }
.sa-scroll-x { overflow-x: auto; }
/* Text is 13px at most; only the big figures of the number boxes are larger. */
.seo-page { font-size: 13px; }
.seo-page .text-sm, .seo-page .text-base, .seo-page .text-lg, .seo-page .text-xl, .seo-page button, .seo-page input, .seo-page select, .seo-page textarea, .seo-page th, .seo-page td, .seo-page label { font-size: 13px; }
`;

export const Pill = ({ tone, children }: { tone: Tone; children: ReactNode }) => (
	<span className="sa-pill" style={{ "--tone": TONES[tone] } as React.CSSProperties}>
		{children}
	</span>
);

/** A change with its direction. `inverse` for numbers where lower is better, such as position. */
export function Delta({ value, unit = "%", digits = 1, inverse }: { value: number | null; unit?: string; digits?: number; inverse?: boolean }) {
	if (value === null || !Number.isFinite(value)) return <span className="sa-muted">—</span>;
	const shown = Number(value.toFixed(digits));
	if (shown === 0) return <span className="sa-delta sa-muted">0{unit}</span>;
	const good = inverse ? shown < 0 : shown > 0;
	const Arrow = shown > 0 ? ArrowUpIcon : ArrowDownIcon;
	return (
		<span className="sa-delta" style={{ color: good ? TONES.green : TONES.red }}>
			<Arrow size={12} weight="bold" />
			{Math.abs(shown).toLocaleString("en-US", { maximumFractionDigits: digits })}
			{unit}
		</span>
	);
}

export function Kpi({ icon: Icon, tone, label, value, delta, note, chart, fitContent, onClick }: {
	icon: React.ElementType;
	tone: Tone;
	label: string;
	value: ReactNode;
	delta?: ReactNode;
	note?: ReactNode;
	chart?: ReactNode;
	fitContent?: boolean;
	onClick?: () => void;
}) {
	const compact = fitContent && !chart;
	return (
		<section
			className={`sa-card sa-kpi${compact ? " sa-kpi-compact" : ""}${onClick ? " sa-row-click" : ""}`}
			style={{ "--tone": TONES[tone] } as React.CSSProperties}
			onClick={onClick}
			onKeyDown={onClick ? (e) => e.key === "Enter" && onClick() : undefined}
			role={onClick ? "link" : undefined}
			tabIndex={onClick ? 0 : undefined}
		>
			<div className="sa-kpi-top">
				{/* <span className="sa-icon">
					<Icon size={18} weight="fill" />
				</span> */}
				<div>
					<div className="sa-kpi-label">{label}</div>
					<div className="sa-kpi-value">
						<strong>{value}</strong>
						{delta}
					</div>
				</div>
			</div>
			{note && <div className="sa-kpi-note">{note}</div>}
			{!compact && <div className="sa-kpi-chart">{chart ?? <div style={{ height: 56 }} />}</div>}
		</section>
	);
}

export function Section({ icon: Icon, tone = "blue", title, action, children }: {
	icon?: React.ElementType;
	tone?: Tone;
	title: string;
	action?: ReactNode;
	children: ReactNode;
}) {
	return (
		<section className="sa-card" style={{ "--tone": TONES[tone] } as React.CSSProperties}>
			<header>
				{Icon && (
					<span className="sa-icon" style={{ width: 32, height: 32, borderRadius: 10 }}>
						<Icon size={18} weight="fill" />
					</span>
				)}
				<h2>{title}</h2>
				{action}
			</header>
			{children}
		</section>
	);
}

/** Says what data is missing and where to add it. */
export function NoData({ children }: { children: ReactNode }) {
	return <p className="sa-muted" style={{ margin: 0, padding: "24px 8px", textAlign: "center" }}>{children}</p>;
}

export function Skeleton({ height = 16, width = "100%" }: { height?: number; width?: number | string }) {
	return <div className="sa-skel" style={{ height, width }} />;
}

/** Placeholder cards while a page loads. */
export function PageSkeleton() {
	return (
		<div className="sa-stack" aria-busy="true" aria-label="Loading">
			<div className="sa-grid4">
				{[0, 1, 2, 3].map((i) => (
					<div key={i} className="sa-card" style={{ gap: 14 }}>
						<Skeleton width="50%" />
						<Skeleton height={32} width="40%" />
						<Skeleton height={56} />
					</div>
				))}
			</div>
			<div className="sa-card">
				<Skeleton width={160} height={20} />
				<Skeleton height={220} />
			</div>
		</div>
	);
}

export function Drawer({ title, subtitle, onClose, children }: { title: string; subtitle?: ReactNode; onClose: () => void; children: ReactNode }) {
	useEffect(() => {
		const close = (e: KeyboardEvent) => e.key === "Escape" && onClose();
		window.addEventListener("keydown", close);
		return () => window.removeEventListener("keydown", close);
	}, [onClose]);
	return (
		<>
			<div className="sa-backdrop" onClick={onClose} />
			<aside className="sa-drawer" role="dialog" aria-label={title}>
				<header>
					<div>
						<h2>{title}</h2>
						{subtitle && <div className="sa-muted" style={{ marginTop: 4 }}>{subtitle}</div>}
					</div>
					<button type="button" className="sa-close" aria-label="Close" onClick={onClose}>
						<XIcon size={18} />
					</button>
				</header>
				{children}
			</aside>
		</>
	);
}

export const Facts = ({ items }: { items: [string, ReactNode][] }) => (
	<dl className="sa-facts">
		{items.map(([label, value]) => (
			<div key={label}>
				<dt>{label}</dt>
				<dd>{value ?? "—"}</dd>
			</div>
		))}
	</dl>
);

/** The period is shared across the plugin. Settings hides this control. */
export function PeriodSelect() {
	const { days } = useDash();
	return (
		<Select size="sm" aria-label="Reporting period" value={String(days)} onValueChange={(value) => setDash({ days: Number(value) })} items={RANGES} />
	);
}

export function CompareSwitch() {
	const { compare } = useDash();
	return <Switch size="sm" label="Compare" controlFirst={false} checked={compare} onCheckedChange={(checked) => setDash({ compare: checked })} />;
}

const PLATFORM_ICONS: Record<string, [React.ElementType, string]> = {
	Reddit: [RedditLogoIcon, "#ff4500"],
	X: [XLogoIcon, "#111827"],
	Google: [GoogleLogoIcon, "#4285f4"],
};

export function PlatformIcon({ platform }: { platform: string }) {
	const [Icon, color] = PLATFORM_ICONS[platform] ?? [GlobeIcon, TONES.gray];
	return (
		<span className="sa-icon" style={{ "--tone": color, background: `transparent`, width: 36, height: 36, borderRadius: 999 } as React.CSSProperties} title={platform}>
			<Icon size={16} weight="fill" />
		</span>
	);
}

/** Wraps matches of `terms` in the text in a highlight. */
export function Highlight({ text, terms }: { text: string; terms: string[] }) {
	const escaped = terms.filter(Boolean).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
	if (!escaped.length) return <>{text}</>;
	const parts = text.split(new RegExp(`(${escaped.join("|")})`, "gi"));
	return (
		<>
			{parts.map((part, i) =>
				i % 2 ? (
					<mark key={i} className="sa-mark" style={{ "--tone": TONES.orange } as React.CSSProperties}>
						{part}
					</mark>
				) : (
					part
				),
			)}
		</>
	);
}
