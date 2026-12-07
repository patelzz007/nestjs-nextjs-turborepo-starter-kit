// The native data table's model: the TanStack features, the public column / filter / action / props shapes, the
// styles and the small row readers (plan F-10: split from the 1,433-line components/data-table.tsx).
//
// **Design:** shapes, styles and pure readers only (Single Responsibility); the hooks and the views build on them.
// Row callbacks are typed bivariantly so a `DataTable<Invoice>` keeps its row type through `React.memo`.

import {
	columnFilteringFeature,
	columnPinningFeature,
	columnVisibilityFeature,
	createFilteredRowModel,
	createPaginatedRowModel,
	createSortedRowModel,
	filterFn_equalsStringSensitive,
	globalFilteringFeature,
	rowPaginationFeature,
	rowSelectionFeature,
	rowSortingFeature,
	tableFeatures,
	type Row,
	type RowData,
} from "@tanstack/react-table";
import {
	DataTableCellScalarSchema,
	type DataTableCellScalar,
	type DataTableCheckboxConfig,
	type DataTableColumnPinning,
	type DataTableExportFormat,
	type DataTablePagination,
	type DataTableRowActionTone,
	type DataTableSorting,
	type DataTableStorageAdapter,
} from "@workspace/ui-kit-logic";
import { cva } from "class-variance-authority";
import type * as React from "react";
import { Share } from "react-native";

import type { LucideIcon } from "../../components/icon";
import type { DataTableEditedCell, DataTableExportFile, DataTableExporter, DataTableSortCycle, NativeDataTableLabels } from "../../lib/data-table";

/** The TanStack features every native table uses, built once. */
export const dataTableFeatures = tableFeatures({
	columnFilteringFeature,
	columnPinningFeature,
	columnVisibilityFeature,
	globalFilteringFeature,
	rowPaginationFeature,
	rowSelectionFeature,
	rowSortingFeature,
	filteredRowModel: createFilteredRowModel(),
	sortedRowModel: createSortedRowModel(),
	paginatedRowModel: createPaginatedRowModel(),
});

export type DataTableFeatures = typeof dataTableFeatures;
/** One TanStack row of a native table. */
export type DataTableRow = Row<DataTableFeatures, RowData>;

/** A row reader, checked bivariantly so a `DataTable<Invoice>` keeps its row type through `memo` (see value-handler). */
type RowReader<TData, TResult> = { bivarianceHack(row: TData): TResult }["bivarianceHack"];
export type RowHandler<TData> = { bivarianceHack(row: TData): void }["bivarianceHack"];
type CellEditHandler<TData> = { bivarianceHack(rowIndex: number, columnId: string, value: DataTableEditedCell, row: TData): void }["bivarianceHack"];
type RowReorderHandler<TData> = { bivarianceHack(fromIndex: number, toIndex: number, rows: TData[]): void }["bivarianceHack"];
type CardRenderer<TData> = { bivarianceHack(row: TData, actions: readonly DataTableBoundAction[]): React.ReactNode }["bivarianceHack"];

/** How wide a column is when the table scrolls sideways. */
export type DataTableColumnWidth = "xs" | "sm" | "md" | "lg";

/** One column: what it is called, the value it holds, and how its cell looks. */
export interface DataTableColumn<TData> {
	/** The column's id: what filters, search keys, editing, pinning and export name. */
	readonly id: string;
	readonly header: string;
	/** The cell's value: what the table sorts, searches, filters, edits and exports. */
	readonly value: RowReader<TData, DataTableCellScalar>;
	/** Draws the cell (a badge, an avatar and a name). Default: the value as text. */
	readonly cell?: RowReader<TData, React.ReactNode> | undefined;
	/** Default `md`. */
	readonly width?: DataTableColumnWidth | undefined;
	/** `end` for numbers. */
	readonly align?: "start" | "end" | undefined;
	/** Whether a header press sorts by it. Default `true`. */
	readonly enableSorting?: boolean | undefined;
	/** Whether the columns menu can hide it. Default `true`. */
	readonly enableHiding?: boolean | undefined;
	/** Whether the columns menu can pin it. Default `true`. */
	readonly enablePinning?: boolean | undefined;
}

/** A select filter on one column: its choices, each an exact value. */
export interface DataTableFilter {
	/** The column it filters (a server parameter's name in server mode). */
	readonly key: string;
	readonly label: string;
	readonly options: readonly { readonly value: string; readonly label: string }[];
}

/** A row action, in the row's ⋯ menu (an icon tile, a title and a subtitle) and on its card. */
export interface DataTableAction<TData> {
	readonly key: string;
	/** The title: what the action is ("Duplicate"). */
	readonly label: string;
	/** The subtitle under the title: what it does ("Copy this section as a draft"). Every entry has one. */
	readonly description: string;
	readonly icon?: LucideIcon | undefined;
	readonly onPress: RowHandler<TData>;
	/**
	 * The icon tile's colour: a hue of the tone palette, or `destructive` for an action that removes or cannot be
	 * undone. Left out, each entry takes the next hue in menu order (blue, violet, teal, green, orange).
	 */
	readonly tone?: DataTableRowActionTone | undefined;
}

/** A row action bound to its row, as a card draws it. */
export interface DataTableBoundAction {
	readonly key: string;
	readonly label: string;
	readonly icon?: LucideIcon | undefined;
	readonly destructive: boolean;
	readonly onPress: () => void;
}

/** What the table shows with no rows. */
export interface DataTableEmptyState {
	readonly icon?: LucideIcon | undefined;
	readonly title?: string | undefined;
	readonly description?: string | undefined;
	readonly action?: { readonly label: string; readonly onPress: () => void } | undefined;
}

export interface DataTableProps<TData extends RowData> {
	/** The rows. In server mode, only the current page. */
	readonly data: readonly TData[];
	/** The columns, in order. Keep the array stable (a module constant or a memo). */
	readonly columns: readonly DataTableColumn<TData>[];
	/** Select filters above the rows, each on one column `key`. */
	readonly filters?: readonly DataTableFilter[] | undefined;
	/** Row actions: a ⋯ menu at each row's end, buttons on its card. */
	readonly actions?: readonly DataTableAction<TData>[] | undefined;
	/** The columns the search matches. No search field without it. */
	readonly searchKeys?: readonly string[] | undefined;
	/** Rows per page to start with. Default 10. */
	readonly pageSize?: number | undefined;
	/** The page sizes people can pick. */
	readonly pageSizeOptions?: readonly number[] | undefined;
	/** `{ mode: "client" }` (the default) or `{ mode: "server", … }` when the parent fetches each page. */
	readonly pagination?: DataTablePagination<TData> | undefined;
	readonly title?: string | undefined;
	readonly description?: string | undefined;
	/** Draws each row as a card instead of a table row (the web's `mobileCardRender`). */
	readonly renderCard?: CardRenderer<TData> | undefined;
	/** Row checkboxes: `true`, or a config with bulk actions, a bulk delete and export. */
	readonly checkbox?: boolean | DataTableCheckboxConfig<TData, LucideIcon> | undefined;
	/** Hands an export on. Default: the system share sheet, with the file's text. */
	readonly exporter?: DataTableExporter | undefined;
	readonly emptyState?: DataTableEmptyState | undefined;
	/** Makes each row a button. */
	readonly onRowPress?: RowHandler<TData> | undefined;
	/** A columns menu to hide and show columns. */
	readonly enableColumnVisibility?: boolean | undefined;
	/** Lets the columns menu pin columns to the start, where they stay while the rest scroll. */
	readonly enableColumnPinning?: boolean | undefined;
	/** Remembers hidden and pinned columns, the page size and the sort under this key, in `storage`. */
	readonly persistKey?: string | undefined;
	readonly storage?: DataTableStorageAdapter | undefined;
	/** Whether the selection spans every matching row, not just the page, controlled. */
	readonly selectAllPages?: boolean | undefined;
	readonly onSelectAllPagesChange?: ((selectAllPages: boolean) => void) | undefined;
	/** The sort, controlled (server mode: the parent's). */
	readonly sorting?: DataTableSorting | undefined;
	/** Server mode: a header press asks the parent to sort. */
	readonly onManualSortingChange?: ((sorting: DataTableSorting) => void) | undefined;
	/** Server mode: the filters' values, controlled. */
	readonly manualColumnFilters?: Readonly<Record<string, string>> | undefined;
	readonly onManualColumnFilterChange?: ((filterKey: string, value: string | null) => void) | undefined;
	/** Cells edit in place: a press opens the value, done saves it. */
	readonly editable?: boolean | undefined;
	/** The columns that edit, by id. All of them when absent. */
	readonly editableColumns?: readonly string[] | undefined;
	/** An edit, with the row it belongs to: write it back by the row's id. */
	readonly onCellEdit?: CellEditHandler<TData> | undefined;
	/**
	 * Rows get a reorder handle: drag it, or use its move actions. The handle leads the scrolling part of each row (the
	 * part that moves), after any pinned columns; a virtualised body (`virtualizeRows`) draws none.
	 */
	readonly draggable?: boolean | undefined;
	/** A move, from and to positions among the rows shown, with those rows: reorder by id. */
	readonly onRowReorder?: RowReorderHandler<TData> | undefined;
	/** How long typing settles before the search filters. */
	readonly searchDebounceMs?: number | undefined;
	/** Draws only the rows in view, in a body `maxHeight` tall: for long local datasets. */
	readonly virtualizeRows?: boolean | undefined;
	readonly maxHeight?: number | undefined;
	/** The first load: skeleton rows in place of the table. */
	readonly isLoading?: boolean | undefined;
	/** A refetch: the rows stay, dimmed and announced busy. */
	readonly isRefetching?: boolean | undefined;
	readonly skeletonRows?: number | undefined;
	/** A message in place of the rows. */
	readonly error?: string | null | undefined;
	/** Offers a retry with the error. */
	readonly onRetry?: (() => void) | undefined;
	/** `asc-desc` (default), or `asc-desc-none` to return to the original order on the third press. */
	readonly sortCycle?: DataTableSortCycle | undefined;
	/** Anything more in the toolbar, after the menus. */
	readonly toolbarContent?: React.ReactNode | undefined;
	readonly labels?: Partial<NativeDataTableLabels> | undefined;
	/** Extra classes for the root, merged last. */
	readonly className?: string | undefined;
	readonly testID?: string | undefined;
}

export const dataTableVariants = cva("w-full gap-3");

export const dataTableRowVariants = cva("h-12 flex-row items-center border-b border-border", {
	variants: {
		selected: { true: "bg-surface-selected", false: "" },
		pressable: { true: "active:bg-surface-selected", false: "" },
	},
	defaultVariants: { selected: false, pressable: false },
});

export const dataTableHeaderRowVariants = cva("h-10 flex-row items-center border-b border-border bg-muted/50");

/**
 * A data cell: its `width` is where it starts, and `grow` shares any room the screen has left evenly among the data
 * cells, so the table always spans its width (the utility cells keep theirs).
 */
export const dataTableCellVariants = cva("h-full grow justify-center px-3", {
	variants: {
		width: { xs: "w-16", sm: "w-24", md: "w-36", lg: "w-52" },
		align: { start: "items-start", end: "items-end" },
	},
	defaultVariants: { width: "md", align: "start" },
});

/** The table's own narrow columns: the handle, the checkbox, the ⋯ menu. */
export const dataTableUtilityCellVariants = cva("h-full w-12 items-center justify-center");

export const dataTableBodyVariants = cva("", {
	variants: { refetching: { true: "opacity-60", false: "" } },
	defaultVariants: { refetching: false },
});

/** The row height virtualisation lays rows out by (the `h-12` above). */
export const ROW_HEIGHT = 48;
export const DEFAULT_PAGE_SIZE = 10;
export const DEFAULT_PAGE_SIZE_OPTIONS: readonly number[] = [5, 10, 20, 50, 100];
export const DEFAULT_SKELETON_ROWS = 5;
/** The column a select filter stores through: an exact value match (TanStack's "auto" would match substrings). */
export const SELECT_FILTER_FN = filterFn_equalsStringSensitive;
/** Formats the native share sheet can hand on as text. A PDF needs a print module the app supplies. */
export const SHAREABLE_FORMATS: readonly DataTableExportFormat[] = ["csv", "json", "xlsx"];
export const NO_FILTERS: readonly DataTableFilter[] = [];
export const NO_ACTIONS: readonly DataTableAction<RowData>[] = [];
export const NO_SEARCH_KEYS: readonly string[] = [];
export const NO_PINNING: DataTableColumnPinning = { start: [], end: [] };

/** The default exporter: the system share sheet, carrying the file's text. */
export async function shareExport(file: DataTableExportFile): Promise<void> {
	await Share.share({ title: file.filename, message: file.text });
}

/** A cell scalar as text (`null` reads as empty). */
export function scalarText(value: DataTableCellScalar): string {
	return value === null ? "" : String(value);
}

/** A row's name for its controls: the first column's value. */
export function rowNameOf(row: DataTableRow, firstColumnId: string | undefined): string {
	if (firstColumnId === undefined) {
		return row.id;
	}
	return scalarText(DataTableCellScalarSchema.catch(row.id).parse(row.getValue(firstColumnId)));
}

/**
 * A cell's scalar. Every column reads its value through the caller's typed `value`, so a cell always holds a scalar;
 * TanStack types `getValue` loosely, and the caught schema names the stand-in without a branch a typed column can take.
 */
export function cellValueOf(row: DataTableRow, columnId: string): DataTableCellScalar {
	return DataTableCellScalarSchema.catch(null).parse(row.getValue(columnId));
}

export type { NativeDataTableLabels };
