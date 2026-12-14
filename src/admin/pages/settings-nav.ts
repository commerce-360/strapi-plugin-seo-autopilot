export const SETTINGS_NAV_STYLES = `
.seo-tabs { display: flex; flex-shrink: 0; flex-direction: column; gap: 4px; width: 220px; padding: 24px 16px; overflow-y: auto; }
.seo-tabs > button { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border: 0; border-radius: 10px; background: none; font-size: 13px; text-align: start; color: var(--text-color-kumo-default); cursor: pointer; }
.seo-tabs > button:hover { background: var(--color-kumo-tint); }
.seo-tabs > button[aria-current="page"] { background: var(--color-kumo-tint); color: var(--text-color-kumo-link); font-weight: 600; }
.seo-tabs > button svg { margin-inline-start: auto; }
.seo-settings-setup > a { width: 100%; }
@media (max-width: 640px) { .seo-tabs { width: 150px; padding: 16px 8px; } }
`;
