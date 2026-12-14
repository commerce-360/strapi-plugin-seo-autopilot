import { Select } from "@cloudflare/kumo";
import type { AuditSelectProps } from "./types";

export function AuditSelect({ items, ...props }: AuditSelectProps) {
	return (
		<Select<string> {...props} size="sm" items={items}>
			{Object.entries(items).map(([value, label]) => (
				<Select.Option key={value} value={value} className="sa-audit-option">{label}</Select.Option>
			))}
		</Select>
	);
}
