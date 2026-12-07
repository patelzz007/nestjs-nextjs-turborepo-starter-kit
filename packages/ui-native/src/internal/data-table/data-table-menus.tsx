// The native data table's toolbar menus: a select filter, the columns menu (hide / pin) and the export menu (plan F-10).
//
// **Design:** each menu is a small presentational component over the kit's `DropdownMenu` (Single Responsibility,
// composition over inheritance): it turns its data into menu items and hands a pick back through one callback, so
// the table owns every state change (Dependency Inversion through props).

import type { Column, RowData } from "@tanstack/react-table";
import { formatDataTableLabel, type DataTableExportFormat } from "@workspace/ui-kit-logic";
import Columns3Icon from "lucide-react-native/icons/columns-3";
import DownloadIcon from "lucide-react-native/icons/download";
import * as React from "react";

import { DropdownMenu, type DropdownMenuItemData } from "../../components/dropdown-menu";
import { mapValue } from "../../lib/map";
import type { DataTableFeatures, DataTableFilter, NativeDataTableLabels } from "./data-table-model";

/** The value an "all" filter choice carries in the menus. */
const FILTER_ALL = "__all__";

/** Column ids in the columns menu: visibility rows as `<id>`, pin rows as `pin:<id>`. */
const PIN_PREFIX = "pin:";

interface FilterMenuProps {
	readonly filter: DataTableFilter;
	readonly value: string | null;
	readonly onChange: (key: string, value: string | null) => void;
	readonly labels: NativeDataTableLabels;
}

/**
 * One select filter: "All" plus each of the filter's options, as radio items.
 *
 * Use it in the table's toolbar, once per `DataTableFilter`; `onChange` receives the filter's key and the picked
 * value (`null` for "All").
 */
export function FilterMenu({ filter, value, onChange, labels }: FilterMenuProps): React.JSX.Element {
	const items = React.useMemo(
		(): DropdownMenuItemData<string>[] => [
			{ value: FILTER_ALL, label: labels.filterAll, kind: "radio", checked: value === null },
			...filter.options.map((option): DropdownMenuItemData<string> => ({ value: option.value, label: option.label, kind: "radio", checked: value === option.value })),
		],
		[filter.options, labels.filterAll, value],
	);
	const chosen = filter.options.find((option): boolean => option.value === value)?.label ?? labels.filterAll;
	const handleSelect = React.useCallback(
		(next: string): void => {
			onChange(filter.key, next === FILTER_ALL ? null : next);
		},
		[filter.key, onChange],
	);
	return <DropdownMenu label={`${filter.label}: ${chosen}`} title={filter.label} items={items} onSelect={handleSelect} size="sm" />;
}

interface ColumnsMenuProps {
	readonly columns: readonly Column<DataTableFeatures, RowData>[];
	readonly headers: ReadonlyMap<string, string>;
	readonly pinning: boolean;
	readonly labels: NativeDataTableLabels;
}

/** The columns menu's items: a visibility checkbox per hideable column, then (with pinning) a pin checkbox per pinnable one. */
export function columnsMenuItemsOf(
	columns: readonly Column<DataTableFeatures, RowData>[],
	headers: ReadonlyMap<string, string>,
	pinning: boolean,
	labels: NativeDataTableLabels,
): DropdownMenuItemData<string>[] {
	const visibility = columns
		.filter((column): boolean => column.getCanHide())
		.map((column): DropdownMenuItemData<string> => ({
			value: column.id,
			label: mapValue(headers, column.id, column.id),
			kind: "checkbox",
			checked: column.getIsVisible(),
			group: labels.columnsToggle,
		}));
	const pins = pinning
		? columns
				.filter((column): boolean => column.getCanPin())
				.map((column): DropdownMenuItemData<string> => ({
					value: `${PIN_PREFIX}${column.id}`,
					label: formatDataTableLabel(labels.pinNamedColumn, { column: mapValue(headers, column.id, column.id) }),
					kind: "checkbox",
					checked: column.getIsPinned() === "start",
					group: labels.pinColumnAriaLabel,
				}))
		: [];
	return [...visibility, ...pins];
}

/**
 * The columns menu: hides and shows columns and, with `pinning`, pins them to the start.
 *
 * Use it in the toolbar when `enableColumnVisibility` or `enableColumnPinning` is on; it acts on the TanStack columns
 * directly, so the table's own change handlers persist the result.
 */
export function ColumnsMenu({ columns, headers, pinning, labels }: ColumnsMenuProps): React.JSX.Element {
	const items = React.useMemo((): DropdownMenuItemData<string>[] => columnsMenuItemsOf(columns, headers, pinning, labels), [columns, headers, labels, pinning]);
	const handleSelect = React.useCallback(
		(value: string): void => {
			const pinId = value.startsWith(PIN_PREFIX) ? value.slice(PIN_PREFIX.length) : null;
			// Every entry was made from one of `columns`, so the pick always names exactly one of them.
			columns
				.filter((candidate): boolean => candidate.id === (pinId ?? value))
				.forEach((column): void => {
					if (pinId === null) {
						column.toggleVisibility();
					} else {
						column.pin(column.getIsPinned() === "start" ? false : "start");
					}
				});
		},
		[columns],
	);
	return <DropdownMenu label={labels.columnsToggle} items={items} onSelect={handleSelect} icon={Columns3Icon} size="sm" />;
}

interface ExportMenuProps {
	readonly formats: readonly DataTableExportFormat[];
	readonly onExport: (format: DataTableExportFormat) => void;
	readonly labels: NativeDataTableLabels;
}

/**
 * The export menu: one item per shareable format, each with a title and a description.
 *
 * Use it in the toolbar when the checkbox config names export formats the share sheet can carry.
 */
export function ExportMenu({ formats, onExport, labels }: ExportMenuProps): React.JSX.Element {
	const items = React.useMemo((): DropdownMenuItemData<DataTableExportFormat>[] => {
		const text: Readonly<Record<DataTableExportFormat, { readonly label: string; readonly description: string }>> = {
			csv: { label: labels.exportCsv, description: labels.exportCsvDescription },
			json: { label: labels.exportJson, description: labels.exportJsonDescription },
			xlsx: { label: labels.exportSpreadsheet, description: labels.exportSpreadsheetDescription },
			pdf: { label: labels.exportPdf, description: labels.exportPdfDescription },
		};
		return formats.map((format): DropdownMenuItemData<DataTableExportFormat> => ({ value: format, ...text[format] }));
	}, [formats, labels]);
	return <DropdownMenu label={labels.export} title={labels.exportAs} items={items} onSelect={onExport} icon={DownloadIcon} size="sm" />;
}
