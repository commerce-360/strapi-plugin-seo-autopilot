import { Autocomplete, Input } from "@cloudflare/kumo";

export const RESEARCH_LAYOUT = `
.seo-research-page > .seo-scroll { display: flex; flex-direction: row-reverse; overflow: hidden; padding: 0; }
.seo-research-page .seo-section-content { flex: 1; min-width: 0; overflow-y: auto; padding: 24px; }
.seo-research-menu { display: flex; flex-shrink: 0; flex-direction: column; gap: 4px; width: 220px; padding: 24px 16px; overflow-y: auto; border-inline-start: 1px solid var(--color-kumo-line); }
.seo-research-menu > button { justify-content: start; height: auto; flex-shrink: 0; padding: 10px 12px; border: 0; border-radius: 10px; background: none; font-size: 13px; text-align: start; color: var(--text-color-kumo-default); }
.seo-research-menu > button:hover { background: var(--color-kumo-tint); }
.seo-research-menu > button[aria-current="page"] { background: var(--color-kumo-tint); color: var(--text-color-kumo-link); font-weight: 600; }
@media (max-width: 640px) { .seo-research-menu { width: 150px; padding: 16px 8px; } }
`;

const SEED_LABEL = "Seed keyword or competitor URL";

export function SeedKeywordField({ pillars, value, onChange }: {
	pillars: string[];
	value: string;
	onChange: (value: string) => void;
}) {
	if (!pillars.length) {
		return <Input className="w-full" aria-label={SEED_LABEL} placeholder={SEED_LABEL} value={value} onChange={(event) => onChange(event.target.value)} />;
	}

	return (
		<Autocomplete
			items={pillars}
			value={value}
			onValueChange={onChange}
			openOnInputClick
		>
			<Autocomplete.InputGroup placeholder={SEED_LABEL} />
			<Autocomplete.Content>
				<div className="sa-muted px-3 py-1">Start from a topic pillar</div>
				<Autocomplete.List>
					{(pillar) => <Autocomplete.Item key={pillar} value={pillar}>{pillar}</Autocomplete.Item>}
				</Autocomplete.List>
			</Autocomplete.Content>
		</Autocomplete>
	);
}
