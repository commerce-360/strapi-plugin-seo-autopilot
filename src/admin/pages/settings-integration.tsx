import { Button, Collapsible } from "@cloudflare/kumo";
import { CaretDownIcon, CheckCircleIcon, WarningIcon } from "@phosphor-icons/react";
import type { SettingsIntegrationProps } from "./settings-integration-types";

export const SETTINGS_INTEGRATION_STYLES = `
.seo-integration-toggle { display: flex; align-items: center; gap: 12px; width: 100%; height: auto; padding: 8px; }
.seo-integration-toggle svg { flex-shrink: 0; }
.seo-integration-label { display: flex; flex: 1; min-width: 0; flex-direction: column; gap: 4px; text-align: start; white-space: normal; }
.seo-integration-toggle[aria-expanded="true"] .seo-integration-chevron { transform: rotate(180deg); }
.seo-integration-form { display: flex; min-width: 0; flex-direction: column; }
`;

export function SettingsIntegration({ name, description, icon: Icon, requiredStatus, children }: SettingsIntegrationProps) {
	return (
		<Collapsible.Root className="sa-card" defaultOpen={false}>
			<Collapsible.Trigger className="seo-integration-toggle" render={<Button type="button" variant="ghost" />}>
				<Icon size={20} aria-hidden="true" />
				<span className="seo-integration-label">
					<strong>{name}</strong>
					<span className="sa-muted">{description}</span>
				</span>
				{requiredStatus === "configured" && <CheckCircleIcon size={16} weight="fill" className="text-kumo-success" role="img" aria-label="Required integration configured" />}
				{requiredStatus === "missing" && <WarningIcon size={16} weight="fill" className="text-kumo-warning" role="img" aria-label="Required integration missing details" />}
				<CaretDownIcon size={16} className="seo-integration-chevron" aria-hidden="true" />
			</Collapsible.Trigger>
			<Collapsible.Panel keepMounted>
				{children}
			</Collapsible.Panel>
		</Collapsible.Root>
	);
}
