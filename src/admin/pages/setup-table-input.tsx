import { InputGroup } from "@cloudflare/kumo";
import { PlusIcon } from "@phosphor-icons/react";
import type { FormEvent } from "react";

export function SetupTableInput({ label, action, placeholder, value, onChange, onSubmit, busy, loading }: {
	label: string;
	action: string;
	placeholder: string;
	value: string;
	onChange: (value: string) => void;
	onSubmit: (event: FormEvent) => void;
	busy: boolean;
	loading: boolean;
}) {
	return (
		<form className="seo-setup-table-input" onSubmit={onSubmit}>
			<InputGroup size="sm">
				<InputGroup.Input aria-label={label} placeholder={placeholder} value={value} onChange={(event) => onChange(event.target.value)} />
				<InputGroup.Addon align="end">
					<InputGroup.Button type="submit" size="xs" variant="primary" shape="square" icon={PlusIcon}
						aria-label={action} loading={loading} disabled={busy || !value.trim()} />
				</InputGroup.Addon>
			</InputGroup>
		</form>
	);
}
