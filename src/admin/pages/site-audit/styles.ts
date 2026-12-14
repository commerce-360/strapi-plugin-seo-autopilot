export const AUDIT_STYLES = `
.sa-audit { container-type: inline-size; }
.sa-audit, .sa-audit-tools, .sa-audit-dialog,
:is(.sa-audit, .sa-audit-tools, .sa-audit-dialog) :is(h1, h2, h3, button, input, label, .text-base, .text-sm),
.sa-audit-option, .sa-audit-tooltip { font-size: 13px; }
.sa-audit-summary, .sa-audit-main, .sa-audit-lower { display: grid; gap: 14px; }
.sa-audit-summary { grid-template-columns: minmax(0, 3fr) repeat(3, minmax(0, 1fr)); }
.sa-audit-main, .sa-audit-lower { grid-template-columns: minmax(0, 48fr) minmax(0, 52fr); }
.sa-audit .sa-card { border-radius: 12px; box-shadow: 0 1px 2px color-mix(in srgb, var(--text-color-kumo-default) 8%, transparent); }
.sa-audit .sa-card > header h2 { font-weight: 700; }
.sa-audit .sa-audit-flat, .sa-audit .sa-audit-flat:hover { padding: 0; height: auto; min-width: 0; color: inherit; background: transparent; }
.sa-audit .sa-audit-flat { border: 0; text-align: start; }
.sa-audit .sa-audit-metric, .sa-audit .sa-audit-metric:hover { display: flex; align-items: flex-start; flex-direction: column; justify-content: center; gap: 4px; height: 100%; }
.sa-audit .sa-audit-metric strong { line-height: 1.15; margin-top: 4px; }
.sa-audit .sa-audit-metric .sa-pill { margin-top: 3px; }
.sa-audit-score, .sa-audit-page-health { display: flex; align-items: center; gap: 16px; }
.sa-audit .sa-audit-score { width: 100%; white-space: normal; }
.sa-audit-score-copy { display: flex; flex: 1; min-width: 0; flex-direction: column; align-items: flex-start; gap: 6px; overflow-wrap: anywhere; }
.sa-audit-score-title { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; font-weight: 700; }
.sa-audit-score-title .sa-pill { white-space: normal; }
.sa-audit-ring { flex-shrink: 0; display: grid; place-items: center; box-sizing: border-box; width: 108px; height: 108px; padding: 13px; border-radius: 50%; background: var(--ring); }
.sa-audit-ring-center { display: grid; place-content: center; text-align: center; width: 100%; height: 100%; border-radius: 50%; background: var(--color-kumo-base); }
.sa-audit-ring strong { line-height: 1.15; font-weight: 700; }
.sa-audit-categories { display: grid; gap: 5px; }
.sa-audit-category { display: grid; grid-template-columns: minmax(0, 40fr) minmax(0, 60fr) max-content; align-items: center; gap: 10px; padding: 4px; border-radius: 8px; }
.sa-audit-category[data-selected="true"] { background: var(--color-kumo-tint); }
.sa-audit-category .sa-audit-flat { display: flex; justify-content: flex-start; font-size: 13px; }
.sa-audit-category-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sa-audit-total { min-width: 3ch; }
.sa-audit-bar { display: flex; align-items: stretch; min-width: 0; height: 14px; border-radius: 4px; background: var(--color-kumo-tint); }
.sa-audit .sa-audit-bar .sa-audit-segment { display: block; flex: 0 0 auto; min-width: 0; height: 100%; padding: 0; border: 0; border-radius: 0; background: var(--segment); }
.sa-audit .sa-audit-bar .sa-audit-segment:first-child { border-radius: 4px 0 0 4px; }
.sa-audit .sa-audit-bar .sa-audit-segment:last-child { border-radius: 0 4px 4px 0; }
.sa-audit .sa-audit-bar .sa-audit-segment:only-child { border-radius: 4px; }
.sa-audit .sa-audit-bar .sa-audit-segment:hover { filter: brightness(.9); }
.sa-audit .sa-audit-bar .sa-audit-segment:focus-visible { z-index: 1; }
.sa-audit-legend { display: flex; flex-wrap: wrap; gap: 6px 16px; margin-top: 3px; }
.sa-audit-legend-item { display: flex; align-items: center; gap: 6px; font-size: 12px; }
.sa-audit-dot { display: inline-block; flex-shrink: 0; width: 10px; height: 10px; border-radius: 50%; background: var(--tone); }
.sa-audit-category .sa-audit-flat:hover { text-decoration: underline; }
.sa-audit .sa-audit-top-issue, .sa-audit .sa-audit-top-issue:hover { display: grid; grid-template-columns: max-content minmax(0, 1fr) max-content; align-items: center; width: 100%; gap: 10px; padding: 7px 0; white-space: normal; }
.sa-audit-top-issue .sa-icon { width: 36px; height: 36px; }
.sa-audit-issue-copy { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; min-width: 0; overflow-wrap: anywhere; }
.sa-audit-top-issue .sa-muted { font-size: 12px; }
.sa-audit .sa-list > li { padding: 3px 0; }
.sa-audit-health-facts { flex: 1; display: grid; min-width: 0; }
.sa-audit-health-facts > div { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 4px 8px; padding: 7px 0; border-bottom: 1px solid var(--color-kumo-line); }
.sa-audit-health-facts dt { display: flex; align-items: center; gap: 6px; }
.sa-audit-health-facts dd { margin: 0; font-weight: 600; }
.sa-audit-insights > section { background: color-mix(in srgb, var(--tone) 8%, var(--color-kumo-base)); border-color: color-mix(in srgb, var(--tone) 24%, var(--color-kumo-line)); }
.sa-audit-insights ul { display: grid; gap: 8px; padding: 0; margin: 0; list-style: none; }
.sa-audit-insights li { display: flex; align-items: flex-start; gap: 6px; }
.sa-audit-insights li svg { flex-shrink: 0; }
.sa-audit-trend-detail { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 6px; }
.sa-audit-dialog .sa-audit-dialog-inner { display: grid; gap: 14px; overflow: auto; padding: 18px; max-height: 78vh; }
.sa-audit-dialog .sa-audit-url { overflow-wrap: anywhere; }
@container (max-width: 930px) {
	.sa-audit-summary { grid-template-columns: repeat(3, minmax(0, 1fr)); }
	.sa-audit-summary > :first-child { grid-column: 1 / -1; }
}
@container (max-width: 740px) {
	.sa-audit-main, .sa-audit-lower { grid-template-columns: minmax(0, 1fr); }
}
@container (max-width: 430px) {
	.sa-audit-summary { grid-template-columns: repeat(2, minmax(0, 1fr)); }
	.sa-audit-score, .sa-audit-page-health { gap: 10px; }
	.sa-audit-ring { width: 82px; height: 82px; padding: 9px; }
}
`;
