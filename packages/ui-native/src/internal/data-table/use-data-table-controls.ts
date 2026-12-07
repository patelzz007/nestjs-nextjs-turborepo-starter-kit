// The native data table's controls over its engine: filters, selection and bulk actions, export, paging, in-place
// edits, reordering and the pinned / scrolling column split (plan F-10: split from components/data-table.tsx).
//
// **Design:** each hook owns one control (Single Responsibility) and reads the engine through the `DataTableEngine`
// interface, never TanStack internals beyond it (Interface Segregation). Exporting goes through the
// `DataTableExporter` port the caller may replace (Dependency Inversion; the share sheet is only the default).

import type { Column, PaginationState, RowData } from "@tanstack/react-table";
import {
	DATA_TABLE_UTILITY_COLUMN_IDS,
	DataTableCellScalarSchema,
	formatDataTableLabel,
	type DataTableBulkSelectionContext,
	type DataTableCellScalar,
	type DataTableExportFormat,
	type ResolvedDataTableCheckboxConfig,
} from "@workspace/ui-kit-logic";
import * as React from "react";

import type { DropdownMenuItemData } from "../../components/dropdown-menu";
import type { LucideIcon } from "../../components/icon";
import type { SortableMove } from "../../components/sortable";
import { dataTableExportFileOf, parseEditedDataTableCell } from "../../lib/data-table";
import { SHAREABLE_FORMATS, cellValueOf, type DataTableFeatures, type DataTableRow, type NativeDataTableLabels } from "./data-table-model";
import type { DataTableEngine, ResolvedDataTableProps } from "./use-data-table-engine";

/** The select filters' values and changes: TanStack's in client mode, the parent's in server mode. */
export interface DataTableFilterControls {
	readonly filterValueOf: (key: string) => string | null;
	readonly handleFilterChange: (key: string, value: string | null) => void;
	/** Whether a search or a filter narrows the rows (the empty state then offers to clear them). */
	readonly isFiltered: boolean;
	readonly clearFilters: () => void;
}

/** Back to the first page, keeping the page size. */
export function firstPageOf(current: PaginationState): PaginationState {
	return { ...current, pageIndex: 0 };
}

/** Reads, changes and clears the filters, in either pagination mode. */
export function useDataTableFilters(engine: DataTableEngine, options: ResolvedDataTableProps): DataTableFilterControls {
	const { table, columnFilters, setColumnFilters, setPagination, serverPagination } = engine;
	const { resetSearch, globalFilter } = engine.search;
	const { manualColumnFilters, onManualColumnFilterChange } = options;
	const filterValueOf = React.useCallback(
		(key: string): string | null => {
			if (serverPagination !== undefined) {
				const value = manualColumnFilters?.[key];
				return value === undefined || value === "all" ? null : value;
			}
			const parsed = DataTableCellScalarSchema.safeParse(columnFilters.find((entry): boolean => entry.id === key)?.value);
			return parsed.success && parsed.data !== null ? String(parsed.data) : null;
		},
		[columnFilters, manualColumnFilters, serverPagination],
	);
	const handleFilterChange = React.useCallback(
		(key: string, value: string | null): void => {
			if (serverPagination !== undefined) {
				onManualColumnFilterChange?.(key, value);
				return;
			}
			table.getColumn(key)?.setFilterValue(value ?? undefined);
			setPagination(firstPageOf);
		},
		[onManualColumnFilterChange, serverPagination, setPagination, table],
	);
	const clearFilters = React.useCallback((): void => {
		resetSearch();
		if (serverPagination !== undefined) {
			serverPagination.onClearFilters?.();
			return;
		}
		setColumnFilters([]);
	}, [resetSearch, serverPagination, setColumnFilters]);
	const isFiltered = globalFilter !== "" || (serverPagination === undefined ? columnFilters.length > 0 : (serverPagination.isFiltered ?? false));
	return { filterValueOf, handleFilterChange, isFiltered, clearFilters };
}

/** The rows on show, the selection over them, and where the page sits. */
export interface DataTableRowsView {
	readonly pageRows: readonly DataTableRow[];
	readonly filteredRows: readonly DataTableRow[];
	readonly selectedRows: readonly DataTableRow[];
	readonly totalCount: number;
	readonly pageIndex: number;
	readonly pageSize: number;
	readonly pageCount: number;
	readonly selectedCount: number;
	readonly allPageSelected: boolean;
	readonly somePageSelected: boolean;
}

/** Reads the engine's rows into the counts the selection bar, the footer and export need. */
export function dataTableRowsViewOf(engine: DataTableEngine): DataTableRowsView {
	const { table, serverPagination, pagination, rowSelection, selectAllPages } = engine;
	const pageRows = table.getRowModel().rows;
	const filteredRows = table.getFilteredRowModel().rows;
	const totalCount = serverPagination === undefined ? filteredRows.length : serverPagination.totalCount;
	const pageSize = serverPagination === undefined ? pagination.pageSize : serverPagination.pageSize;
	const selectedPageCount = pageRows.filter((row): boolean => rowSelection[row.id] === true).length;
	const selectedRows = selectAllPages ? filteredRows : table.getSelectedRowModel().flatRows;
	const allPageSelected = pageRows.length > 0 && selectedPageCount === pageRows.length;
	return {
		pageRows,
		filteredRows,
		selectedRows,
		totalCount,
		pageIndex: serverPagination === undefined ? pagination.pageIndex : serverPagination.pageIndex,
		pageSize,
		pageCount: Math.max(1, Math.ceil(totalCount / pageSize)),
		selectedCount: selectAllPages ? totalCount : selectedRows.length,
		allPageSelected,
		somePageSelected: !allPageSelected && selectedPageCount > 0,
	};
}

/** Selecting rows, a page or every matching row, and running bulk actions on the selection. */
export interface DataTableSelectionControls {
	readonly toggleRow: (row: DataTableRow, selected: boolean) => void;
	readonly togglePage: (selected: boolean) => void;
	readonly clearSelection: () => void;
	readonly selectEveryRow: () => void;
	readonly runBulkAction: (key: string) => void;
}

/** The selection's handlers; unselecting anything also ends "every matching row". */
export function useDataTableSelection(
	engine: DataTableEngine,
	view: DataTableRowsView,
	checkbox: ResolvedDataTableCheckboxConfig<RowData, LucideIcon>,
): DataTableSelectionControls {
	const { table, setSelectAllPages, selectAllPages } = engine;
	const { selectedRows, totalCount } = view;
	const toggleRow = React.useCallback(
		(row: DataTableRow, selected: boolean): void => {
			row.toggleSelected(selected);
			if (!selected) {
				setSelectAllPages(false);
			}
		},
		[setSelectAllPages],
	);
	const togglePage = React.useCallback(
		(selected: boolean): void => {
			table.toggleAllPageRowsSelected(selected);
			if (!selected) {
				setSelectAllPages(false);
			}
		},
		[setSelectAllPages, table],
	);
	const clearSelection = React.useCallback((): void => {
		table.resetRowSelection();
		setSelectAllPages(false);
	}, [setSelectAllPages, table]);
	const selectEveryRow = React.useCallback((): void => {
		setSelectAllPages(true);
	}, [setSelectAllPages]);
	const runBulkAction = React.useCallback(
		(key: string): void => {
			const context: DataTableBulkSelectionContext = { selectAllPages, totalMatchingRows: totalCount };
			// Each bulk button was drawn from `bulkActions`, so its key always names exactly one of them.
			checkbox.bulkActions
				.filter((candidate): boolean => candidate.key === key)
				.forEach((action): void => {
					Promise.resolve(
						action.onClick(
							selectedRows.map((row): RowData => row.original),
							context,
						),
					)
						.then((): void => {
							clearSelection();
						})
						// The action reports its own failure; the selection stays so it can be retried.
						.catch((): void => undefined);
				});
		},
		[checkbox.bulkActions, clearSelection, selectAllPages, selectedRows, totalCount],
	);
	return { toggleRow, togglePage, clearSelection, selectEveryRow, runBulkAction };
}

/** The formats the export menu offers: the configured ones the share sheet can carry as text. */
export function shareableFormatsOf(formats: readonly DataTableExportFormat[]): DataTableExportFormat[] {
	return formats.filter((format): boolean => SHAREABLE_FORMATS.includes(format));
}

/** The export's rows as records of the exportable columns' values (never the table's own utility columns). */
export function exportRecordsOf(
	rows: readonly DataTableRow[],
	columnIds: readonly string[],
): { readonly ids: string[]; readonly records: Record<string, DataTableCellScalar>[] } {
	const ids = columnIds.filter((id): boolean => !DATA_TABLE_UTILITY_COLUMN_IDS.some((utility): boolean => utility === id));
	const records = rows.map((row): Record<string, DataTableCellScalar> => Object.fromEntries(ids.map((id): [string, DataTableCellScalar] => [id, cellValueOf(row, id)])));
	return { ids, records };
}

/** Exports the selection (or, with none, the matching rows, or the server's page) through the exporter port. */
export function useDataTableExport(
	engine: DataTableEngine,
	view: DataTableRowsView,
	checkbox: ResolvedDataTableCheckboxConfig<RowData, LucideIcon>,
	options: ResolvedDataTableProps,
): (format: DataTableExportFormat) => void {
	const { exporter, title } = options;
	const { columnIds } = engine.columns;
	const isServerMode = engine.serverPagination !== undefined;
	const { selectedCount, selectedRows, pageRows, filteredRows } = view;
	return React.useCallback(
		(format: DataTableExportFormat): void => {
			const source = selectedCount > 0 ? selectedRows : isServerMode ? pageRows : filteredRows;
			const { ids, records } = exportRecordsOf(source, checkbox.exportableColumns ?? columnIds);
			// The exporter reports its own failure (a dismissed share sheet is not one).
			exporter(dataTableExportFileOf(format, records, ids, checkbox.exportFilename ?? title ?? "export")).catch((): void => undefined);
		},
		[checkbox.exportFilename, checkbox.exportableColumns, columnIds, exporter, filteredRows, isServerMode, pageRows, selectedCount, selectedRows, title],
	);
}

/** Paging: a page change, a page-size change, and the page-size menu's items. */
export interface DataTablePagingControls {
	readonly handlePageChange: (page: number) => void;
	readonly handlePageSize: (value: string) => void;
	readonly pageSizeItems: DropdownMenuItemData<string>[];
}

/** Pages locally, or asks the parent for a page in server mode; a new page size is saved and starts at page one. */
export function useDataTablePaging(engine: DataTableEngine, pageSize: number, options: ResolvedDataTableProps, labels: NativeDataTableLabels): DataTablePagingControls {
	const { serverPagination, setPagination, persist } = engine;
	const { pageSizeOptions } = options;
	const handlePageChange = React.useCallback(
		(page: number): void => {
			if (serverPagination !== undefined) {
				serverPagination.onPageChange(page - 1, serverPagination.pageSize);
				return;
			}
			setPagination((current): PaginationState => ({ ...current, pageIndex: page - 1 }));
		},
		[serverPagination, setPagination],
	);
	const handlePageSize = React.useCallback(
		(value: string): void => {
			const next = Number(value);
			persist({ pageSize: next });
			if (serverPagination !== undefined) {
				serverPagination.onPageChange(0, next);
				return;
			}
			setPagination({ pageIndex: 0, pageSize: next });
		},
		[persist, serverPagination, setPagination],
	);
	const pageSizeItems = React.useMemo(
		(): DropdownMenuItemData<string>[] =>
			pageSizeOptions.map((option): DropdownMenuItemData<string> => ({
				value: String(option),
				label: formatDataTableLabel(labels.pageSizeOption, { count: option }),
				kind: "radio",
				checked: option === pageSize,
			})),
		[labels.pageSizeOption, pageSize, pageSizeOptions],
	);
	return { handlePageChange, handlePageSize, pageSizeItems };
}

/** In-place editing: which columns edit, and the commit that reports a changed value. */
export interface DataTableEditingControls {
	readonly editableSet: ReadonlySet<string> | null;
	readonly handleCellCommit: (row: DataTableRow, columnId: string, text: string) => void;
}

/** Parses each committed draft against the cell's old value and reports it only when it changed. */
export function useDataTableEditing(options: ResolvedDataTableProps, columnIds: readonly string[]): DataTableEditingControls {
	const { editable, editableColumns, onCellEdit } = options;
	const editableSet = React.useMemo((): ReadonlySet<string> | null => (editable ? new Set(editableColumns ?? columnIds) : null), [columnIds, editable, editableColumns]);
	const handleCellCommit = React.useCallback(
		(row: DataTableRow, columnId: string, text: string): void => {
			const previous = cellValueOf(row, columnId);
			const next = parseEditedDataTableCell(previous, text);
			if (next !== previous) {
				onCellEdit?.(row.index, columnId, next, row.original);
			}
		},
		[onCellEdit],
	);
	return { editableSet, handleCellCommit };
}

/** The reorder wiring a `Sortable` of rows needs. */
export interface DataTableReorderControls {
	readonly pageRowIds: string[];
	readonly ignoreOrder: () => void;
	readonly identity: (id: string) => string;
	readonly handleReorder: (order: readonly string[], move: SortableMove) => void;
}

/** A finished drag reports the move with the rows shown; the order itself is the parent's to keep. */
export function useDataTableReorder(pageRows: readonly DataTableRow[], onRowReorder: ResolvedDataTableProps["onRowReorder"]): DataTableReorderControls {
	const pageRowIds = React.useMemo((): string[] => pageRows.map((row): string => row.id), [pageRows]);
	const ignoreOrder = React.useCallback((): void => undefined, []);
	const identity = React.useCallback((id: string): string => id, []);
	const handleReorder = React.useCallback(
		(_order: readonly string[], move: SortableMove): void => {
			onRowReorder?.(
				move.activeIndex,
				move.overIndex,
				pageRows.map((row): RowData => row.original),
			);
		},
		[onRowReorder, pageRows],
	);
	return { pageRowIds, ignoreOrder, identity, handleReorder };
}

/** The columns split for drawing: every caller column, the visible pinned ones, and the visible scrolling ones. */
export interface DataTableColumnLayout {
	readonly allColumns: Column<DataTableFeatures, RowData>[];
	readonly pinnedColumns: Column<DataTableFeatures, RowData>[];
	readonly scrollingColumns: Column<DataTableFeatures, RowData>[];
}

/** Pinned columns first, in a block that does not scroll (virtualised rows keep one block). */
export function useDataTableColumnLayout(engine: DataTableEngine, pinsColumns: boolean): DataTableColumnLayout {
	const { table, columnVisibility, columnPinning } = engine;
	const { columnIds } = engine.columns;
	return React.useMemo((): DataTableColumnLayout => {
		const all = table.getAllLeafColumns().filter((column): boolean => columnIds.includes(column.id));
		const visible = all.filter((column): boolean => columnVisibility[column.id] !== false);
		const pinnedIds = pinsColumns ? columnPinning.start : [];
		return {
			allColumns: all,
			pinnedColumns: visible.filter((column): boolean => pinnedIds.includes(column.id)),
			scrollingColumns: visible.filter((column): boolean => !pinnedIds.includes(column.id)),
		};
	}, [columnIds, columnPinning.start, columnVisibility, pinsColumns, table]);
}
