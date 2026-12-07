// The native data table's body: the header row, and the one body the table's state calls for — skeleton rows, an
// error, an empty state, cards, a virtualised list or the table with its pinned block (plan F-10).
//
// **Design:** `DataTableBody` picks a body by state and each body is its own component (Single Responsibility,
// Open/Closed: a new state is a new body, not another branch inside one). The rows read shared row settings through
// one `DataTableRowContext` value (Interface Segregation: a body never sees the controls it does not draw).

import type { Column, RowData } from "@tanstack/react-table";
import CircleAlertIcon from "lucide-react-native/icons/circle-alert";
import InboxIcon from "lucide-react-native/icons/inbox";
import SearchIcon from "lucide-react-native/icons/search";
import * as React from "react";
import { FlatList, type ListRenderItemInfo, ScrollView, View } from "react-native";

import { Button } from "../../components/button";
import { Checkbox } from "../../components/checkbox";
import { EmptyState, ErrorState } from "../../components/empty";
import { Skeleton, SkeletonGroup } from "../../components/skeleton";
import { Sortable, SortableItem } from "../../components/sortable";
import { cn } from "../../lib/cn";
import type { DataTableSortCycle } from "../../lib/data-table";
import { mapValue } from "../../lib/map";
import {
	ROW_HEIGHT,
	dataTableBodyVariants,
	dataTableHeaderRowVariants,
	dataTableUtilityCellVariants,
	rowNameOf,
	type DataTableAction,
	type DataTableBoundAction,
	type DataTableColumn,
	type DataTableFeatures,
	type DataTableRow,
	type NativeDataTableLabels,
	type RowHandler,
} from "./data-table-model";
import { BodyRow, CardRow, HeaderCell } from "./data-table-rows";
import type { DataTableColumnLayout, DataTableReorderControls } from "./use-data-table-controls";
import type { ResolvedDataTableProps } from "./use-data-table-engine";

type DataTableColumns = readonly Column<DataTableFeatures, RowData>[];

/** What every drawn row shares: its columns' definitions, selection, actions, editing and labels. */
export interface DataTableRowContext {
	readonly definitions: ReadonlyMap<string, DataTableColumn<RowData>>;
	readonly selectable: boolean;
	readonly selectAllPages: boolean;
	readonly rowSelection: Readonly<Record<string, boolean>>;
	readonly toggleRow: (row: DataTableRow, selected: boolean) => void;
	readonly actions: readonly DataTableAction<RowData>[];
	readonly firstColumnId: string | undefined;
	readonly editableSet: ReadonlySet<string> | null;
	readonly handleCellCommit: (row: DataTableRow, columnId: string, text: string) => void;
	readonly onRowPress: RowHandler<RowData> | undefined;
	readonly labels: NativeDataTableLabels;
}

/** Whether a row is selected: on its own, or as one of every matching row. */
export function isRowSelected(context: DataTableRowContext, row: DataTableRow): boolean {
	return context.selectAllPages || context.rowSelection[row.id] === true;
}

/** One part of a row (`part` is the pinned or the scrolling columns) as a memoised `BodyRow`. */
export function renderRowPart(context: DataTableRowContext, row: DataTableRow, part: DataTableColumns, showUtilities: boolean, dragHandle: boolean): React.JSX.Element {
	return (
		<BodyRow
			row={row}
			columns={part}
			definitions={context.definitions}
			selectable={context.selectable}
			selected={isRowSelected(context, row)}
			onToggleSelected={context.toggleRow}
			actions={context.actions}
			rowName={rowNameOf(row, context.firstColumnId)}
			editableColumns={context.editableSet}
			onCellCommit={context.handleCellCommit}
			onRowPress={context.onRowPress}
			dragHandle={dragHandle}
			showUtilities={showUtilities}
			labels={context.labels}
		/>
	);
}

/** What the header row needs beyond its columns: the page's selection box, headers and sort cycle. */
export interface DataTableHeaderContext {
	readonly selectable: boolean;
	readonly allPageSelected: boolean;
	readonly somePageSelected: boolean;
	readonly togglePage: (selected: boolean) => void;
	readonly headers: ReadonlyMap<string, string>;
	readonly definitions: ReadonlyMap<string, DataTableColumn<RowData>>;
	readonly sortCycle: DataTableSortCycle;
	readonly hasActions: boolean;
	readonly labels: NativeDataTableLabels;
}

interface DataTableHeaderRowProps {
	readonly context: DataTableHeaderContext;
	readonly part: DataTableColumns;
	readonly showUtilities: boolean;
	readonly dragHandle: boolean;
}

/** A block's header row: a handle gap, the page's selection box, a header per column and the ⋯ column's gap. */
export function DataTableHeaderRow({ context, part, showUtilities, dragHandle }: DataTableHeaderRowProps): React.JSX.Element {
	const { selectable, allPageSelected, somePageSelected, togglePage, headers, definitions, sortCycle, hasActions, labels } = context;
	return (
		<View className={dataTableHeaderRowVariants()}>
			{dragHandle ? <View className={dataTableUtilityCellVariants()} /> : null}
			{showUtilities && selectable ? (
				<View className={dataTableUtilityCellVariants()}>
					<Checkbox label={labels.selectAllAriaLabel} labelHidden checked={allPageSelected} indeterminate={somePageSelected} onChange={togglePage} size="sm" />
				</View>
			) : null}
			{part.map((column): React.JSX.Element => (
				<HeaderCell
					key={column.id}
					column={column}
					header={mapValue(headers, column.id, column.id)}
					width={definitions.get(column.id)?.width ?? "md"}
					align={definitions.get(column.id)?.align ?? "start"}
					sortCycle={sortCycle}
					labels={labels}
				/>
			))}
			{showUtilities && hasActions ? <View className={dataTableUtilityCellVariants()} /> : null}
		</View>
	);
}

/** A row's actions bound to it, as a card draws them. */
export function boundActionsOf(actions: readonly DataTableAction<RowData>[], row: DataTableRow): readonly DataTableBoundAction[] {
	return actions.map((action): DataTableBoundAction => ({
		key: action.key,
		label: action.label,
		icon: action.icon,
		destructive: action.tone === "destructive",
		onPress: (): void => {
			action.onPress(row.original);
		},
	}));
}

export interface DataTableBodyProps {
	readonly options: ResolvedDataTableProps;
	readonly labels: NativeDataTableLabels;
	readonly pageRows: readonly DataTableRow[];
	readonly isFiltered: boolean;
	readonly clearFilters: () => void;
	readonly rowContext: DataTableRowContext;
	readonly headerContext: DataTableHeaderContext;
	readonly layout: DataTableColumnLayout;
	readonly reorder: DataTableReorderControls;
}

/** The first load: skeleton rows, announced as loading. */
function LoadingBody({ count, label }: { readonly count: number; readonly label: string }): React.JSX.Element {
	return (
		<SkeletonGroup accessibilityLabel={label} className="gap-2">
			{Array.from({ length: count }, (_, index): React.JSX.Element => (
				<Skeleton key={String(index)} className="h-12 w-full rounded-lg" />
			))}
		</SkeletonGroup>
	);
}

/** No rows: "no results" with a way to clear the filters, or the caller's own empty state. */
function EmptyBody({ options, labels, isFiltered, clearFilters }: Pick<DataTableBodyProps, "options" | "labels" | "isFiltered" | "clearFilters">): React.JSX.Element {
	const { emptyState } = options;
	if (isFiltered) {
		return (
			<EmptyState title={labels.noResultsTitle} message={labels.noResultsDescription} icon={SearchIcon}>
				<Button label={labels.clearFilters} variant="outline" size="sm" onPress={clearFilters} />
			</EmptyState>
		);
	}
	return (
		<EmptyState title={emptyState?.title ?? labels.noDataTitle} message={emptyState?.description ?? labels.noDataDescription} icon={emptyState?.icon ?? InboxIcon}>
			{emptyState?.action === undefined ? null : <Button label={emptyState.action.label} size="sm" onPress={emptyState.action.onPress} />}
		</EmptyState>
	);
}

/** Each row as the caller's card, a selection box before it when rows select. */
function CardsBody({
	options,
	pageRows,
	rowContext,
	renderCard,
}: Pick<DataTableBodyProps, "options" | "pageRows" | "rowContext"> & { readonly renderCard: NonNullable<ResolvedDataTableProps["renderCard"]> }): React.JSX.Element {
	return (
		<View className={cn(dataTableBodyVariants({ refetching: options.isRefetching }), "gap-3")}>
			{pageRows.map((row): React.JSX.Element => (
				<CardRow
					key={row.id}
					row={row}
					selectable={rowContext.selectable}
					selected={isRowSelected(rowContext, row)}
					onToggleSelected={rowContext.toggleRow}
					rowName={rowNameOf(row, rowContext.firstColumnId)}
					labels={rowContext.labels}>
					{renderCard(row.original, boundActionsOf(rowContext.actions, row))}
				</CardRow>
			))}
		</View>
	);
}

/** The key a virtualised row is kept by. */
export function rowKeyOf(row: DataTableRow): string {
	return row.id;
}

/** Where a virtualised row sits: every row is `ROW_HEIGHT` tall. */
export function rowLayoutOf(_rows: ArrayLike<DataTableRow> | null | undefined, index: number): { readonly length: number; readonly offset: number; readonly index: number } {
	return { length: ROW_HEIGHT, offset: ROW_HEIGHT * index, index };
}

/** Only the rows in view, in one scrolling block (no pinning, no reordering). */
function VirtualBody({
	options,
	pageRows,
	rowContext,
	headerContext,
	layout,
}: Pick<DataTableBodyProps, "options" | "pageRows" | "rowContext" | "headerContext" | "layout">): React.JSX.Element {
	const { scrollingColumns } = layout;
	const { maxHeight } = options;
	const bodyStyle = React.useMemo(() => (maxHeight === undefined ? undefined : { maxHeight }), [maxHeight]);
	const renderVirtualRow = React.useCallback(
		({ item }: ListRenderItemInfo<DataTableRow>): React.JSX.Element => renderRowPart(rowContext, item, scrollingColumns, true, false),
		[rowContext, scrollingColumns],
	);
	return (
		<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="grow">
			<View className={cn(dataTableBodyVariants({ refetching: options.isRefetching }), "grow")}>
				<DataTableHeaderRow context={headerContext} part={scrollingColumns} showUtilities dragHandle={false} />
				<FlatList data={pageRows} renderItem={renderVirtualRow} keyExtractor={rowKeyOf} getItemLayout={rowLayoutOf} style={bodyStyle} nestedScrollEnabled />
			</View>
		</ScrollView>
	);
}

/** The table: a pinned block that stays put, then the scrolling block (reorderable when `draggable`). */
function TableBody({ options, pageRows, rowContext, headerContext, layout, reorder }: Omit<DataTableBodyProps, "labels" | "isFiltered" | "clearFilters">): React.JSX.Element {
	const { draggable } = options;
	const { pinnedColumns, scrollingColumns } = layout;
	const hasPinnedBlock = pinnedColumns.length > 0;
	const scrollingRows = pageRows.map((row): React.JSX.Element =>
		draggable ? (
			<SortableItem key={row.id} value={row.id} label={rowNameOf(row, rowContext.firstColumnId)}>
				{renderRowPart(rowContext, row, scrollingColumns, !hasPinnedBlock, true)}
			</SortableItem>
		) : (
			<React.Fragment key={row.id}>{renderRowPart(rowContext, row, scrollingColumns, !hasPinnedBlock, false)}</React.Fragment>
		),
	);
	return (
		<View className={cn(dataTableBodyVariants({ refetching: options.isRefetching }), "flex-row")}>
			{hasPinnedBlock ? (
				<View className="border-r border-border">
					<DataTableHeaderRow context={headerContext} part={pinnedColumns} showUtilities dragHandle={false} />
					{pageRows.map((row): React.JSX.Element => (
						<React.Fragment key={row.id}>{renderRowPart(rowContext, row, pinnedColumns, true, false)}</React.Fragment>
					))}
				</View>
			) : null}
			{/* At least as wide as the screen: the data cells grow into any room left, so the rows span it. */}
			<ScrollView horizontal showsHorizontalScrollIndicator={false} className="flex-1" contentContainerClassName="grow">
				<View className="grow">
					<DataTableHeaderRow context={headerContext} part={scrollingColumns} showUtilities={!hasPinnedBlock} dragHandle={draggable} />
					{draggable ? (
						<Sortable value={reorder.pageRowIds} onValueChange={reorder.ignoreOrder} onValueCommit={reorder.handleReorder} getItemValue={reorder.identity}>
							{scrollingRows}
						</Sortable>
					) : (
						scrollingRows
					)}
				</View>
			</ScrollView>
		</View>
	);
}

/**
 * The body the table's state calls for, in order: loading, error, empty, cards (`renderCard`), a virtualised list
 * (`virtualizeRows`) or the table.
 */
export function DataTableBody(props: DataTableBodyProps): React.JSX.Element {
	const { options, labels, pageRows } = props;
	const { isLoading, error, onRetry, renderCard, virtualizeRows, skeletonRows } = options;
	if (isLoading) {
		return <LoadingBody count={skeletonRows} label={labels.loadingTableAriaLabel} />;
	}
	if (error !== undefined && error !== null) {
		return onRetry === undefined ? (
			<EmptyState message={error} icon={CircleAlertIcon} iconTone="red" />
		) : (
			<ErrorState message={error} retryLabel={labels.retry} onRetry={onRetry} />
		);
	}
	if (pageRows.length === 0) {
		return <EmptyBody {...props} />;
	}
	if (renderCard !== undefined) {
		return <CardsBody {...props} renderCard={renderCard} />;
	}
	return virtualizeRows ? <VirtualBody {...props} /> : <TableBody {...props} />;
}
