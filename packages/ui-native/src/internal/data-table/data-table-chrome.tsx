// The native data table's chrome around its body: the heading, the search field, the toolbar, the selection bar and
// the footer with the page size and pagination (plan F-10: split from components/data-table.tsx).
//
// **Design:** one presentational component per strip (Single Responsibility); each takes only the values and
// callbacks it draws (Interface Segregation) and returns `null` when the table's props switch it off, so the table
// composes them in a fixed order without branching (composition over conditionals).

import type { Column, RowData } from "@tanstack/react-table";
import { formatDataTableLabel, type DataTableExportFormat } from "@workspace/ui-kit-logic";
import SearchIcon from "lucide-react-native/icons/search";
import * as React from "react";
import { Text, View } from "react-native";

import { Button } from "../../components/button";
import { DropdownMenu, type DropdownMenuItemData } from "../../components/dropdown-menu";
import { Icon, type LucideIcon } from "../../components/icon";
import { Input } from "../../components/input";
import { Pagination } from "../../components/pagination";
import { dataTablePageRangeOf } from "../../lib/data-table";
import type { DataTableFeatures, DataTableFilter, NativeDataTableLabels } from "./data-table-model";
import { ColumnsMenu, ExportMenu, FilterMenu } from "./data-table-menus";
import { BulkActionButton, ClearSearchButton } from "./data-table-rows";

/** The table's title and description, when it has either. */
export function DataTableHeading({ title, description }: { readonly title: string | undefined; readonly description: string | undefined }): React.ReactNode {
	if (title === undefined && description === undefined) {
		return null;
	}
	return (
		<View className="gap-1">
			{title === undefined ? null : (
				<Text accessibilityRole="header" className="text-title font-sans-semibold text-foreground">
					{title}
				</Text>
			)}
			{description === undefined ? null : <Text className="text-body font-sans text-muted-foreground">{description}</Text>}
		</View>
	);
}

interface DataTableSearchFieldProps {
	readonly enabled: boolean;
	readonly searchText: string;
	readonly onChange: (text: string) => void;
	readonly labels: NativeDataTableLabels;
}

/** The search field, with a clear button once it holds text; drawn only when the table has search keys. */
export function DataTableSearchField({ enabled, searchText, onChange, labels }: DataTableSearchFieldProps): React.ReactNode {
	if (!enabled) {
		return null;
	}
	return (
		<Input
			value={searchText}
			onChange={onChange}
			placeholder={labels.searchPlaceholder}
			accessibilityLabel={labels.searchAriaLabel}
			returnKeyType="search"
			leading={<Icon icon={SearchIcon} size="sm" colorClassName="accent-muted-foreground" />}
			trailing={searchText === "" ? null : <ClearSearchButton label={labels.clearSearchAriaLabel} onClear={onChange} />}
		/>
	);
}

export interface DataTableToolbarProps {
	readonly filters: readonly DataTableFilter[];
	readonly filterValueOf: (key: string) => string | null;
	readonly onFilterChange: (key: string, value: string | null) => void;
	readonly enableColumnVisibility: boolean;
	readonly enableColumnPinning: boolean;
	readonly columns: readonly Column<DataTableFeatures, RowData>[];
	readonly headers: ReadonlyMap<string, string>;
	readonly exportFormats: readonly DataTableExportFormat[];
	readonly onExport: (format: DataTableExportFormat) => void;
	readonly toolbarContent: React.ReactNode;
	readonly labels: NativeDataTableLabels;
}

/** The toolbar: a menu per filter, the columns menu, the export menu and the caller's own content, when any is on. */
export function DataTableToolbar(props: DataTableToolbarProps): React.ReactNode {
	const { filters, filterValueOf, onFilterChange, enableColumnVisibility, enableColumnPinning, columns, headers, exportFormats, onExport, toolbarContent, labels } = props;
	const columnsMenu = enableColumnVisibility || enableColumnPinning;
	if (filters.length === 0 && !columnsMenu && exportFormats.length === 0 && toolbarContent === undefined) {
		return null;
	}
	return (
		<View className="flex-row flex-wrap gap-2">
			{filters.map((filter): React.JSX.Element => (
				<FilterMenu key={filter.key} filter={filter} value={filterValueOf(filter.key)} onChange={onFilterChange} labels={labels} />
			))}
			{columnsMenu ? <ColumnsMenu columns={columns} headers={headers} pinning={enableColumnPinning} labels={labels} /> : null}
			{exportFormats.length === 0 ? null : <ExportMenu formats={exportFormats} onExport={onExport} labels={labels} />}
			{toolbarContent}
		</View>
	);
}

/** A bulk action as the selection bar draws it. */
export interface DataTableBulkActionView {
	readonly key: string;
	readonly label: string;
	readonly icon?: LucideIcon | undefined;
	readonly variant?: string | undefined;
}

export interface DataTableSelectionBarProps {
	readonly visible: boolean;
	readonly selectAllPages: boolean;
	readonly selectedCount: number;
	readonly totalCount: number;
	readonly pageRowCount: number;
	readonly allPageSelected: boolean;
	readonly bulkActions: readonly DataTableBulkActionView[];
	readonly onRunBulkAction: (key: string) => void;
	readonly onSelectEveryRow: () => void;
	readonly onClearSelection: () => void;
	readonly labels: NativeDataTableLabels;
}

/** The selection's count line: every matching row, one row, or a number of rows. */
export function selectionCountText(selectAllPages: boolean, selectedCount: number, totalCount: number, labels: NativeDataTableLabels): string {
	if (selectAllPages) {
		return formatDataTableLabel(labels.allRowsSelected, { totalCount });
	}
	return selectedCount === 1 ? labels.selectedRowCount : formatDataTableLabel(labels.selectedRowsCount, { count: selectedCount });
}

/** The selection bar: the count, "select every matching row" once the page is all selected, bulk actions and clear. */
export function DataTableSelectionBar(props: DataTableSelectionBarProps): React.ReactNode {
	const { visible, selectAllPages, selectedCount, totalCount, pageRowCount, allPageSelected, bulkActions, onRunBulkAction, onSelectEveryRow, onClearSelection, labels } =
		props;
	if (!visible) {
		return null;
	}
	return (
		<View accessibilityLiveRegion="polite" className="gap-2 rounded-lg bg-muted p-3">
			<Text className="text-label font-sans-medium text-foreground">{selectionCountText(selectAllPages, selectedCount, totalCount, labels)}</Text>
			{allPageSelected && !selectAllPages && totalCount > pageRowCount ? (
				<Button label={formatDataTableLabel(labels.selectAllFilteredRows, { totalCount })} variant="link" size="sm" onPress={onSelectEveryRow} className="self-start" />
			) : null}
			<View className="flex-row flex-wrap gap-2">
				{bulkActions.map((action): React.JSX.Element => (
					<BulkActionButton
						key={action.key}
						actionKey={action.key}
						label={action.label}
						icon={action.icon}
						destructive={action.variant === "destructive"}
						onRun={onRunBulkAction}
					/>
				))}
				<Button label={labels.clearSelection} variant="ghost" size="sm" onPress={onClearSelection} />
			</View>
		</View>
	);
}

export interface DataTableFooterProps {
	readonly visible: boolean;
	readonly pageIndex: number;
	readonly pageSize: number;
	readonly pageCount: number;
	readonly totalCount: number;
	readonly pageSizeItems: DropdownMenuItemData<string>[];
	readonly onPageSize: (value: string) => void;
	readonly onPageChange: (page: number) => void;
	readonly isRefetching: boolean;
	readonly labels: NativeDataTableLabels;
}

/** The footer: "showing x–y of z", the page-size menu and, with more than one page, the pagination. */
export function DataTableFooter(props: DataTableFooterProps): React.ReactNode {
	const { visible, pageIndex, pageSize, pageCount, totalCount, pageSizeItems, onPageSize, onPageChange, isRefetching, labels } = props;
	if (!visible) {
		return null;
	}
	const range = dataTablePageRangeOf(pageIndex, pageSize, totalCount);
	return (
		<View className="gap-2">
			<Text accessibilityLiveRegion="polite" className="text-caption font-sans text-muted-foreground">
				{formatDataTableLabel(labels.showingResults, { from: range.from, to: range.to, total: totalCount })}
			</Text>
			<View className="flex-row flex-wrap items-center justify-between gap-2">
				<DropdownMenu
					label={formatDataTableLabel(labels.pageSizeOption, { count: pageSize })}
					title={labels.pageSizeTitle}
					items={pageSizeItems}
					onSelect={onPageSize}
					size="sm"
				/>
				{pageCount > 1 ? (
					<Pagination
						page={pageIndex + 1}
						pageCount={pageCount}
						onChange={onPageChange}
						pages="info"
						arrows="icons"
						size="sm"
						previousLabel={labels.previousPageAriaLabel}
						nextLabel={labels.nextPageAriaLabel}
						loading={isRefetching}
					/>
				) : null}
			</View>
		</View>
	);
}
