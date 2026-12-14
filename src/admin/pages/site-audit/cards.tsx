import { Button } from "@cloudflare/kumo";
import { ArrowRightIcon, CheckCircleIcon, InfoIcon, SparkleIcon, StackIcon, WarningIcon } from "@phosphor-icons/react";
import type { CSSProperties, ReactNode } from "react";
import { AUDIT_CATEGORIES, AUDIT_SEVERITIES, issueCount } from "../../../lib/audit";
import type { AuditedPage, AuditIssueGroup, AuditSeverity, CategoryCounts, PageHealth, SeverityCounts } from "../../../lib/audit-types";
import { ISSUE_LABELS, number, percent, show, signed } from "../../../lib/format";
import { NoData, Section, TONES, type Tone } from "../../kit";
import type { IssueFilter } from "./types";
import { difference, ISSUE_DESCRIPTIONS, PAGE_HEALTH_LABELS, PAGE_HEALTH_TONES, scoreStatus, SEVERITY_LABELS, SEVERITY_TONES, toneStyle } from "./utils";

const severityIcons = { error: WarningIcon, warning: WarningIcon, notice: InfoIcon };

export function SummaryCards({ score, counts, pages, previous, previousScore, previousPages, partial, openIssues, openPages, openScore }: {
	score: number | null;
	counts: SeverityCounts | null;
	pages: number | null;
	previous: SeverityCounts | null;
	previousScore: number | null;
	previousPages: number | null;
	partial: boolean;
	openIssues: (filter: IssueFilter) => void;
	openPages: () => void;
	openScore: () => void;
}) {
	const status = scoreStatus(score);
	const scoreDelta = difference(score, previousScore);
	const errors = counts?.error ?? 0;
	return (
		<div className="sa-audit-summary">
			<section className="sa-card">
				<Button variant="ghost" className="sa-audit-flat sa-audit-score" onClick={openScore} aria-label="How the site health score is calculated">
					<Ring fill={score ?? 0} tone={status.tone} value={show(score)} caption="/100" />
					<span className="sa-audit-score-copy">
						<span className="sa-audit-score-title">Site Health <span className="sa-pill" style={toneStyle(status.tone)}>{status.label}</span></span>
						<span className="sa-muted">
							{score === null ? "A completed crawl with a score is needed to measure site health." :
								errors > 0 ? `${score >= 90 ? "Your site is in great shape. " : ""}Fix the ${number(errors)} remaining ${errors === 1 ? "error" : "errors"} to improve SEO performance.` :
									counts && issueCount(counts) > 0 ? "Review the remaining findings to improve site health." :
										partial ? "The available crawl results have no findings." : "The crawl found no outstanding issues."}
						</span>
						<Delta value={scoreDelta} unit=" points" direction="increase" />
					</span>
				</Button>
			</section>
			{(["error", "warning"] as const).map((severity) => (
				<Metric key={severity} icon={severityIcons[severity]} tone={SEVERITY_TONES[severity]}
					label={`${SEVERITY_LABELS[severity]}s`} value={counts?.[severity] ?? null}
					delta={difference(counts?.[severity] ?? null, previous?.[severity])} direction="decrease"
					onClick={() => openIssues({ severity })}
				/>
			))}
			<Metric icon={StackIcon} tone="purple" label="Pages Crawled" value={pages}
				delta={difference(pages, previousPages)} onClick={openPages} />
		</div>
	);
}

function Delta({ value, unit = "", direction }: { value: number | null; unit?: string; direction?: "increase" | "decrease" }) {
	if (value === null) return null;
	const tone = !value || !direction ? "gray" : (direction === "increase" ? value > 0 : value < 0) ? "green" : "red";
	return (
		<span className="sa-pill" style={toneStyle(tone)} aria-label={`Change since previous crawl: ${signed(value)}${unit}`}>
			{value === 0 ? "= 0" : signed(value)}{unit}
		</span>
	);
}

function Metric({ icon: Icon, tone, label, value, delta, direction, onClick }: {
	icon: typeof InfoIcon;
	tone: Tone;
	label: string;
	value: number | null;
	delta: number | null;
	direction?: "decrease";
	onClick: () => void;
}) {
	return (
		<section className="sa-card">
			<Button variant="ghost" className="sa-audit-flat sa-audit-metric" style={toneStyle(tone)} onClick={onClick}>
				<span className="sa-icon"><Icon size={22} weight="bold" /></span>
				<strong>{value === null ? "—" : number(value)}</strong>
				<span className="sa-muted">{label}</span>
				<Delta value={delta} direction={direction} />
			</Button>
		</section>
	);
}

function Ring({ background, fill = 0, tone = "green", value, caption }: {
	background?: string;
	fill?: number;
	tone?: Tone;
	value: string;
	caption: string;
}) {
	const track = "var(--color-kumo-tint)";
	const ring = background ?? `conic-gradient(${TONES[tone]} 0 ${fill}%, ${track} ${fill}% 100%)`;
	return (
		<span className="sa-audit-ring" style={{ "--ring": ring } as CSSProperties}>
			<span className="sa-audit-ring-center">
				<strong>{value}</strong>
				<span className="sa-muted">{caption}</span>
			</span>
		</span>
	);
}

export function IssuesByCategory({ categories, counts, selected, open }: {
	categories: CategoryCounts;
	counts: SeverityCounts | null;
	selected?: IssueFilter;
	open: (filter: IssueFilter) => void;
}) {
	const max = Math.max(1, ...Object.values(categories).map(issueCount));
	return (
		<Section title="Issues by Category">
			<div className="sa-audit-categories">
				{AUDIT_CATEGORIES.map(({ key, label }) => {
					const row = categories[key];
					return (
						<div className="sa-audit-category" key={key} data-selected={selected?.category === key}>
							<span className="sa-audit-category-label text-ellipsis inline-block hover:underline cursor-pointer" onClick={() => open({ category: key })}>{label}</span>

							<div className="sa-audit-bar">
								{AUDIT_SEVERITIES.filter((severity) => row[severity]).map((severity) => {
									const description = `${label} · ${SEVERITY_LABELS[severity]} · ${number(row[severity])}`;
									const color = TONES[SEVERITY_TONES[severity]];
									return (
										<Button key={severity} variant="ghost" className="sa-audit-segment" title={<span className="sa-audit-tooltip">{description}</span>} aria-label={description}
											aria-pressed={selected?.category === key && selected.severity === severity}
											style={{
												width: `${row[severity] / max * 100}%`,
												"--segment": `color-mix(in srgb, ${color} ${severity === "notice" ? 43 : 73}%, var(--color-kumo-base))`,
											} as CSSProperties}
											onClick={() => open({ category: key, severity })}
										> </Button>
									);
								})}
							</div>
							<span className="sa-num sa-audit-total">{counts ? number(issueCount(row)) : "—"}</span>
						</div>
					);
				})}
			</div>
			<div className="sa-audit-legend">
				{AUDIT_SEVERITIES.map((severity) => (
					<span className="sa-audit-legend-item" key={severity}>
						<span className="sa-audit-dot" style={toneStyle(SEVERITY_TONES[severity])} />
						{SEVERITY_LABELS[severity]}s {counts ? `(${number(counts[severity])})` : ""}
					</span>
				))}
			</div>
		</Section>
	);
}

export function TopIssues({ issues, available, partial, open }: {
	issues: AuditIssueGroup[];
	available: boolean;
	partial: boolean;
	open: (filter: IssueFilter) => void;
}) {
	return (
		<Section title="Top Issues to Fix" action={
			<Button size="sm" variant="ghost" onClick={() => open({})}>View All Issues <ArrowRightIcon size={14} /></Button>
		}>
			{issues.length ? (
				<ul className="sa-list">
					{issues.map(({ type, severity, count, pages }) => {
						const Icon = severityIcons[severity];
						const affected = pages === 0 ? `${number(count)} ${count === 1 ? "finding" : "findings"}` :
							`${number(pages)} affected ${pages === 1 ? "page" : "pages"}`;
						return (
							<li key={`${severity}:${type}`}>
								<Button variant="ghost" className="sa-audit-flat sa-audit-top-issue" style={toneStyle(SEVERITY_TONES[severity])}
									onClick={() => open({ severity, type })}>
									<span className="sa-icon"><Icon size={19} weight="bold" /></span>
									<span className="sa-audit-issue-copy">
										<strong>{ISSUE_LABELS[type] ?? type} · {affected}</strong>
										{ISSUE_DESCRIPTIONS[type] && <span className="sa-muted">{ISSUE_DESCRIPTIONS[type]}</span>}
									</span>
									<span className="sa-pill">{SEVERITY_LABELS[severity]}</span>
								</Button>
							</li>
						);
					})}
				</ul>
			) : <NoData>{!available ? "Run an audit to find issues to fix." : partial ? "No issues in the available results." : "No unresolved issues in this crawl."}</NoData>}
		</Section>
	);
}

export function PageHealthOverview({ pages }: { pages: AuditedPage[] | null }) {
	const groups: Record<PageHealth, number> = { healthy: 0, needsImprovement: 0, withIssues: 0 };
	for (const page of pages ?? []) groups[page.health]++;
	const keys = Object.keys(groups) as PageHealth[];
	const total = pages?.length ?? 0;
	const healthy = total ? groups.healthy / total * 100 : 0;
	const next = total ? (groups.healthy + groups.needsImprovement) / total * 100 : 0;
	const background = total ? `conic-gradient(${TONES.green} 0 ${healthy}%, ${TONES.orange} ${healthy}% ${next}%, ${TONES.red} ${next}% 100%)` : undefined;
	return (
		<Section title="Page Health Overview">
			{pages ? (
				<div className="sa-audit-page-health">
					<Ring background={background} value={number(total)} caption="Pages" />
					<dl className="sa-audit-health-facts">
						{keys.map((key) => (
							<div key={key}>
								<dt><span className="sa-audit-dot" style={toneStyle(PAGE_HEALTH_TONES[key])} />{PAGE_HEALTH_LABELS[key]}</dt>
								<dd>{number(groups[key])}{total > 0 && ` (${percent(groups[key] / total)})`}</dd>
							</div>
						))}
					</dl>
				</div>
			) : <NoData>Page health is available after the next crawl is collected.</NoData>}
		</Section>
	);
}

export function AuditInsights({ notes }: { notes: ReactNode[] }) {
	return (
		<div className="sa-audit-insights">
			<Section icon={SparkleIcon} tone="purple" title="Audit Insights">
				{notes.length ? (
					<ul>
						{notes.map((note, index) => <li key={index}><CheckCircleIcon size={16} weight="fill" color={TONES.green} />{note}</li>)}
					</ul>
				) : <NoData>Insights will appear here after a crawl.</NoData>}
			</Section>
		</div>
	);
}
