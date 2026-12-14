import { Button, DropdownMenu } from "@cloudflare/kumo";
import { DotsThreeVerticalIcon } from "@phosphor-icons/react";
import { useState, type ReactNode } from "react";
import { columnStorageKey, readHiddenColumns, saveHiddenColumns } from "./table-column-storage";
import type { TableColumnOptions } from "./table-column-types";

export function useTableColumns(columns: string[], { defaultHidden, leadingItems, narrow = false }: TableColumnOptions = {}) {
	const [storageKey] = useState(() => columnStorageKey(columns));
	const [hidden, setHidden] = useState(() => readHiddenColumns(storageKey, defaultHidden));
	const showColumnList = columns.length > (narrow ? 2 : 4);
	const visible = columns.map((label, index) => ({ label, index }))
		.filter(({ label }) => !showColumnList || !hidden.has(label));
	const menu = showColumnList || leadingItems ? (
		<TableColumnMenu columns={showColumnList ? columns : []} hidden={hidden} leadingItems={leadingItems} onChange={(column, checked) => {
			const next = new Set(hidden);
			if (checked) next.delete(column);
			else next.add(column);
			setHidden(next);
			saveHiddenColumns(storageKey, next);
		}} />
	) : null;
	return { visible, menu };
}

function TableColumnMenu({ columns, hidden, leadingItems, onChange }: {
	columns: string[];
	hidden: ReadonlySet<string>;
	leadingItems?: ReactNode;
	onChange: (column: string, visible: boolean) => void;
}) {
	return (
		<DropdownMenu>
			<DropdownMenu.Trigger render={
				<Button size="sm" variant="secondary" shape="square" icon={DotsThreeVerticalIcon} aria-label={columns.length ? "Table columns" : "Table actions"} />
			} />
			<DropdownMenu.Content align="end">
				{leadingItems}
				{leadingItems && columns.length > 0 && <DropdownMenu.Separator />}
				{columns.map((column) => (
					<DropdownMenu.CheckboxItem
						key={column}
						checked={!hidden.has(column)}
						onCheckedChange={(checked) => onChange(column, checked)}
						closeOnClick={false}
					>
						{column}
					</DropdownMenu.CheckboxItem>
				))}
			</DropdownMenu.Content>
		</DropdownMenu>
	);
}
