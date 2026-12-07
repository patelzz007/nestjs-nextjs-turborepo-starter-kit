// A complete records table on TanStack Table (rules/06: the table engine), the web kit's `DataTable` for a phone:
// search, select filters, sorting, pagination (client or server), row and bulk actions, export, column visibility
// and pinning, inline editing, reordering, cards in place of rows, virtualised rows, and loading, empty and error
// states — each switched on by a prop.
//
// Columns are the native kit's own small shape (`DataTableColumn`: an id, a header, the value the table sorts,
// searches, filters and exports, and an optional cell drawing), turned into TanStack columns inside, so the
// component keeps its row type through `React.memo`. What the web and native tables share (copy, preferences,
// column ids, selection config, export documents) lives in @workspace/ui-kit-logic.
//
// On a phone the table scrolls sideways; pinned columns stay put at its start. With `renderCard` each row is a
// card instead (`DataTableCard` draws the usual one). Every control is a native one: filters, the columns menu,
// export and the page size open the kit's menus; row actions sit behind a ⋯ button; a sortable header is a button
// that says how it is sorted; selection is the kit's Checkbox; a reorder handle has move actions.
//
// **Design (plan F-10):** this file is the public façade and the thin view. The model (shapes, styles, readers), the
// engine and control hooks, the rows, the body and the chrome live in `internal/data-table/`, one concern per file
// (Single Responsibility); `useDataTable` composes them (Facade), and the view lays the strips out in a fixed order.
// Every public name is re-exported here, so no consumer import moves.

import type { RowData } from "@tanstack/react-table";
import * as React from "react";
import { View, type ViewInstance } from "react-native";

import { DataTableBody } from "../internal/data-table/data-table-body";
import { DataTableFooter, DataTableHeading, DataTableSearchField, DataTableSelectionBar, DataTableToolbar } from "../internal/data-table/data-table-chrome";
import { dataTableVariants, type DataTableProps } from "../internal/data-table/data-table-model";
import { useDataTable } from "../internal/data-table/use-data-table";
import { cn } from "../lib/cn";

export {
	dataTableBodyVariants,
	dataTableCellVariants,
	dataTableFeatures,
	dataTableHeaderRowVariants,
	dataTableRowVariants,
	dataTableUtilityCellVariants,
	dataTableVariants,
	type DataTableAction,
	type DataTableBoundAction,
	type DataTableColumn,
	type DataTableColumnWidth,
	type DataTableEmptyState,
	type DataTableFilter,
	type DataTableProps,
} from "../internal/data-table/data-table-model";

/** `accessibilityState` while a refetch runs. */
const BUSY = { busy: true };

type DataTableComponent = <TData extends RowData>(props: DataTableProps<TData> & React.RefAttributes<ViewInstance>) => React.ReactNode;

/** The table's view: heading, search, toolbar, selection bar, body and footer, each drawn only when switched on. */
const DataTableBase = React.forwardRef<ViewInstance, DataTableProps<RowData>>(function DataTable(props, ref): React.JSX.Element {
	const { options, labels, engine, checkbox, rows, filters, selection, paging, reorder, layout, exportFormats, handleExport, rowContext, headerContext } = useDataTable(props);
	const { isLoading, isRefetching, error, virtualizeRows, className, testID } = options;
	const showSelectionBar = checkbox.enableBulkSelection && rows.selectedCount > 0;
	const showFooter = !isLoading && (error === undefined || error === null) && rows.totalCount > 0 && !virtualizeRows;
	return (
		<View ref={ref} testID={testID} accessibilityState={isRefetching ? BUSY : undefined} className={cn(dataTableVariants(), className)}>
			<DataTableHeading title={options.title} description={options.description} />
			<DataTableSearchField enabled={options.searchKeys.length > 0} searchText={engine.search.searchText} onChange={engine.search.setSearchText} labels={labels} />
			<DataTableToolbar
				filters={options.filters}
				filterValueOf={filters.filterValueOf}
				onFilterChange={filters.handleFilterChange}
				enableColumnVisibility={options.enableColumnVisibility}
				enableColumnPinning={options.enableColumnPinning}
				columns={layout.allColumns}
				headers={engine.columns.headers}
				exportFormats={exportFormats}
				onExport={handleExport}
				toolbarContent={options.toolbarContent}
				labels={labels}
			/>
			<DataTableSelectionBar
				visible={showSelectionBar}
				selectAllPages={engine.selectAllPages}
				selectedCount={rows.selectedCount}
				totalCount={rows.totalCount}
				pageRowCount={rows.pageRows.length}
				allPageSelected={rows.allPageSelected}
				bulkActions={checkbox.bulkActions}
				onRunBulkAction={selection.runBulkAction}
				onSelectEveryRow={selection.selectEveryRow}
				onClearSelection={selection.clearSelection}
				labels={labels}
			/>
			<DataTableBody
				options={options}
				labels={labels}
				pageRows={rows.pageRows}
				isFiltered={filters.isFiltered}
				clearFilters={filters.clearFilters}
				rowContext={rowContext}
				headerContext={headerContext}
				layout={layout}
				reorder={reorder}
			/>
			<DataTableFooter
				visible={showFooter}
				pageIndex={rows.pageIndex}
				pageSize={rows.pageSize}
				pageCount={rows.pageCount}
				totalCount={rows.totalCount}
				pageSizeItems={paging.pageSizeItems}
				onPageSize={paging.handlePageSize}
				onPageChange={paging.handlePageChange}
				isRefetching={isRefetching}
				labels={labels}
			/>
		</View>
	);
});

/** The table, generic over its rows. */
export const DataTable: DataTableComponent = React.memo(DataTableBase);
