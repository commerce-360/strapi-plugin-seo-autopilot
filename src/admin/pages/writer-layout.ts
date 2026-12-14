export const WRITER_LAYOUT = `
.writer-steps { display: flex; flex-wrap: wrap; column-gap: 12px; row-gap: 8px; }
.writer-steps > li { display: flex; flex: 1 0 auto; align-items: center; gap: 8px; }
.writer-steps > li:not(:last-child)::after { content: ""; flex: 1; min-width: 12px; height: 1px; background: var(--color-kumo-line); }
.writer-marker { display: inline-grid; place-items: center; width: 24px; height: 24px; flex: none; border-radius: 50%; border: 1px solid currentColor; font-size: 12px; }
.writer-outline, .writer-sources { display: grid; gap: 6px; }
.writer-outline summary, .writer-source { display: flex; min-width: 0; align-items: center; gap: 10px; padding: 8px 10px; }
.writer-outline summary { list-style: none; }
.writer-outline summary::-webkit-details-marker { display: none; }
.writer-outline summary svg { flex: none; margin-inline-start: auto; }
.writer-outline details[open] summary svg { transform: rotate(90deg); }
.writer-wrap { overflow-wrap: anywhere; }
`;
