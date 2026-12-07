// The native data grid's table: the header, the body the grid's state calls for (skeleton, empty, a virtualised
// list, a reorderable list or plain rows), the frame that scrolls them, the footer rows, the selection bar, the
// loading overlay and the cell editor (plan F-10: split from the 280-line `GridTable` in components/data-grid.tsx).
//
// **Design:** `GridTable` composes the behaviour hooks (use-data-grid-table.ts) with small view components, one per
// region (Single Responsibility); a new body or frame is a new component, not another branch in one function
// (Open/Closed). Rows share one `GridRowContext` value instead of a long prop list (Interface Segregation).

import type { RowData } from "@tanstack/react-table";
import * as React from "react";
import { FlatList, Text, View, type ListRenderItemInfo, type ViewInstance } from "react-native";
import Animated from "react-native-reanimated";

import { Sortable, SortableItem } from "../../components/sortable";
import { Spinner } from "../../components/spinner";
import { cn } from "../../lib/cn";
import type { DataGridRow } from "../../lib/data-grid";
import type { DataGridContextValue, DataGridTypedGrid } from "./data-grid-context";
import { DEFAULT_SKELETON_ROWS, END_REACHED_THRESHOLD, SCROLL_EVENT_THROTTLE_MS, allSlotsOf, dataGridRowVariants, drawable, type PinnedStyles } from "./data-grid-geometry";
import { GridHeaderRow, type HeaderRowContext } from "./data-grid-header";
import { FootRow, GridRow, SkeletonCell, rowName, type DataGridFootRow, type GridRowContext } from "./data-grid-rows";
import { CellEditor, SelectionBar } from "./data-grid-selection";
import { useCellEditing, useCellSelectionHandlers, useColumnDrag, useFetchMore, useGridScroll, useRowReorder } from "./use-data-grid-table";

export interface DataGridTableProps {
	/** The rows scroll inside this height; with `headerSticky` the header stays above them. */
	readonly height?: number | undefined;
	/** Rows drawn as they scroll into view (needs `height`): for long local lists and feeds. */
	readonly virtualized?: boolean | undefined;
	/** Only the columns in view are drawn (for very wide grids). */
	readonly virtualizeColumns?: boolean | undefined;
	/** The end of a virtualised list was reached: load the next page. */
	readonly onFetchMore?: (() => void) | undefined;
	readonly isFetchingMore?: boolean | undefined;
	/** More rows can be fetched. Default `true` while `onFetchMore` is given. */
	readonly hasMore?: boolean | undefined;
	/** Footer rows under the body (totals, statistics). */
	readonly footer?: readonly DataGridFootRow[] | undefined;
	readonly className?: string | undefined;
	readonly testID?: string | undefined;
}

/** One body row, drawn with the rows' shared context. */
export function renderGridRow<TData extends RowData>(shared: GridRowContext<TData>, row: DataGridRow<TData>, index: number): React.JSX.Element {
	return <GridRow key={row.id} row={row} index={index} shared={shared} />;
}

/** The rows a body draws: pinned-top rows first when rows pin, else the table's row model. */
export function bodyRowsOf<TData extends RowData>(grid: DataGridTypedGrid<TData>, rowsPinnable: boolean): readonly DataGridRow<TData>[] {
	const { table } = grid;
	return rowsPinnable ? [...table.getTopRows(), ...table.getCenterRows()] : table.getRowModel().rows;
}

interface FetchMoreFooterProps {
	readonly context: DataGridContextValue;
	readonly span: PinnedStyles["span"];
	readonly isFetchingMore: boolean;
	readonly hasMore: boolean;
}

/** The end of a virtualised list: a spinner while the next page loads, "all loaded" once there is no more. */
function FetchMoreFooter({ context, span, isFetchingMore, hasMore }: FetchMoreFooterProps): React.JSX.Element {
	const { labels } = context;
	return (
		<Animated.View style={span} className="flex-row items-center justify-center gap-2 py-3">
			{isFetchingMore ? <Spinner size="sm" accessibilityLabel={labels.fetchingMore} /> : null}
			<Text className="text-caption font-sans text-muted-foreground">{isFetchingMore ? labels.fetchingMore : hasMore ? "" : labels.allRowsLoaded}</Text>
		</Animated.View>
	);
}

interface GridBodyProps<TData extends RowData> {
	readonly grid: DataGridTypedGrid<TData>;
	readonly shared: GridRowContext<TData>;
	readonly rows: readonly DataGridRow<TData>[];
	readonly options: DataGridTableProps;
	readonly heightStyle: { readonly height: number } | undefined;
}

/** Placeholder rows while the first page loads: one skeleton cell per drawn column. */
function SkeletonBody<TData extends RowData>({ grid, shared }: Pick<GridBodyProps<TData>, "grid" | "shared">): React.JSX.Element {
	const { layout } = shared.context;
	const { pageSize } = grid.table.state.pagination;
	const count = pageSize > 0 ? pageSize : DEFAULT_SKELETON_ROWS;
	return (
		<>
			{Array.from({ length: count }, (_, index: number): React.JSX.Element => (
				<View key={`skeleton-${String(index)}`} className={dataGridRowVariants({ border: layout.rowBorder })}>
					{allSlotsOf(shared.geometry).map((slot): React.JSX.Element => (
						<SkeletonCell key={slot.column.id} slot={slot} layout={layout} auto={shared.auto} />
					))}
				</View>
			))}
		</>
	);
}

/** Rows drawn as they scroll into view, asking for the next page near the end. */
function VirtualBody<TData extends RowData>({ shared, rows, options, heightStyle }: Omit<GridBodyProps<TData>, "grid">): React.JSX.Element {
	const { onFetchMore, isFetchingMore = false, hasMore = true, testID } = options;
	const renderItem = React.useCallback(({ item, index }: ListRenderItemInfo<DataGridRow<TData>>): React.JSX.Element => renderGridRow(shared, item, index), [shared]);
	const keyOf = React.useCallback((row: DataGridRow<TData>): string => row.id, []);
	const fetchMore = useFetchMore(onFetchMore, hasMore, isFetchingMore);
	return (
		<FlatList
			data={rows}
			renderItem={renderItem}
			keyExtractor={keyOf}
			onEndReached={fetchMore}
			onEndReachedThreshold={END_REACHED_THRESHOLD}
			ListFooterComponent={
				onFetchMore === undefined ? undefined : <FetchMoreFooter context={shared.context} span={shared.pinned.span} isFetchingMore={isFetchingMore} hasMore={hasMore} />
			}
			style={heightStyle}
			nestedScrollEnabled
			testID={testID === undefined ? undefined : `${testID}-list`}
		/>
	);
}

/** Rows a finger can drag into a new order; the move goes to the caller's `onRowReorder`. */
function SortableBody<TData extends RowData>({ shared, rows }: Pick<GridBodyProps<TData>, "shared" | "rows">): React.JSX.Element {
	const { commitReorder, ignoreOrder, identity } = useRowReorder(shared.context.onRowReorder);
	const rowIds = rows.map((row): string => row.id);
	return (
		<Sortable value={rowIds} onValueChange={ignoreOrder} onValueCommit={commitReorder} getItemValue={identity}>
			{rows.map((row, index: number): React.JSX.Element => (
				<SortableItem key={row.id} value={row.id} label={rowName(row, shared.geometry)}>
					{renderGridRow(shared, row, index)}
				</SortableItem>
			))}
		</Sortable>
	);
}

/** The body the grid's state calls for, in order: skeleton rows, the empty message, a virtualised list, sortable rows, plain rows. */
function GridBody<TData extends RowData>(props: GridBodyProps<TData>): React.ReactNode {
	const { shared, rows, options } = props;
	const { isLoading, loadingMode, emptyMessage, layout } = shared.context;
	if (isLoading && loadingMode === "skeleton") {
		return <SkeletonBody {...props} />;
	}
	if (rows.length === 0 && !isLoading) {
		return (
			<Animated.View style={shared.pinned.span} className="items-center justify-center px-4 py-8">
				{drawable(emptyMessage, "text-label font-sans text-muted-foreground")}
			</Animated.View>
		);
	}
	if (options.virtualized === true) {
		return <VirtualBody {...props} />;
	}
	if (layout.rowsDraggable) {
		return <SortableBody {...props} />;
	}
	return rows.map((row, index: number): React.JSX.Element => renderGridRow(shared, row, index));
}

interface GridFrameProps {
	readonly header: React.ReactNode;
	readonly body: React.ReactNode;
	readonly heightStyle: { readonly height: number } | undefined;
	readonly sticky: boolean;
	readonly virtualized: boolean;
}

/** Header and body in their frame: as they are (a virtualised list scrolls itself, no height scrolls nothing), or in a height that scrolls, the header above it when sticky. */
function GridFrame({ header, body, heightStyle, sticky, virtualized }: GridFrameProps): React.JSX.Element {
	if (virtualized || heightStyle === undefined) {
		return (
			<>
				{header}
				{body}
			</>
		);
	}
	if (sticky) {
		return (
			<>
				{header}
				<Animated.ScrollView style={heightStyle} nestedScrollEnabled>
					{body}
				</Animated.ScrollView>
			</>
		);
	}
	return (
		<Animated.ScrollView style={heightStyle} nestedScrollEnabled>
			{header}
			{body}
		</Animated.ScrollView>
	);
}

/** The spinner over the rows while the grid loads in `spinner` mode. */
function LoadingOverlay({ message }: { readonly message: string }): React.JSX.Element {
	return (
		<View accessibilityLiveRegion="polite" className="absolute inset-0 items-center justify-center gap-2 bg-background/70">
			<Spinner accessibilityLabel={message} />
			<Text className="text-caption font-sans text-muted-foreground">{message}</Text>
		</View>
	);
}

export interface GridTableProps<TData extends RowData> {
	readonly viewRef: React.ForwardedRef<ViewInstance>;
	readonly grid: DataGridTypedGrid<TData>;
	readonly context: DataGridContextValue;
	readonly options: DataGridTableProps;
}

/** The typed table: header, body, footer, selection bar, loading overlay and cell editor, in a frame that scrolls sideways. */
export function GridTable<TData extends RowData>({ viewRef, grid, context, options }: GridTableProps<TData>): React.JSX.Element {
	const { table, onRowPress, onCellsChange } = grid;
	const { layout, isLoading, loadingMode, loadingMessage } = context;
	const { height, virtualized = false, virtualizeColumns = false, footer, className, testID } = options;
	const auto = layout.width === "auto";
	const { viewport, measure, onScroll, geometry, pinned, window } = useGridScroll(table, virtualizeColumns, auto);
	const { drag, dragMove, dragEnd } = useColumnDrag(table);
	const selection = useCellSelectionHandlers(table, layout.cellSelection);
	const { editing, openings, startEditing, stopEditing } = useCellEditing();
	const heightStyle = React.useMemo(() => (height === undefined ? undefined : { height }), [height]);
	const widthStyle = React.useMemo(() => ({ width: Math.max(geometry.total, viewport) }), [geometry.total, viewport]);
	const shared = React.useMemo(
		(): GridRowContext<TData> => ({ geometry, context, pinned, auto, window, onRowPress, selection }),
		[auto, context, geometry, onRowPress, pinned, selection, window],
	);
	const headerRow: HeaderRowContext<TData> = { table, context, auto, drag, onDragMove: dragMove, onDragEnd: dragEnd };
	const rows = bodyRowsOf(grid, layout.rowsPinnable);
	const content = (
		<View>
			<GridFrame
				header={<GridHeaderRow row={headerRow} geometry={geometry} window={window} pinned={pinned} />}
				body={<GridBody grid={grid} shared={shared} rows={rows} options={options} heightStyle={heightStyle} />}
				heightStyle={heightStyle}
				sticky={layout.headerSticky || virtualized}
				virtualized={virtualized}
			/>
			{(footer ?? []).map((row): React.JSX.Element => (
				<FootRow key={row.key} row={row} geometry={geometry} layout={layout} auto={auto} />
			))}
		</View>
	);
	return (
		<View ref={viewRef} onLayout={measure} className={cn("w-full", className)} testID={testID}>
			{layout.cellSelection ? <SelectionBar grid={grid} context={context} onEdit={startEditing} /> : null}
			{auto ? (
				content
			) : (
				<Animated.ScrollView
					horizontal
					showsHorizontalScrollIndicator={false}
					onScroll={onScroll}
					scrollEventThrottle={SCROLL_EVENT_THROTTLE_MS}
					testID={testID === undefined ? undefined : `${testID}-scroll`}>
					<View style={widthStyle}>{content}</View>
				</Animated.ScrollView>
			)}
			{isLoading && loadingMode === "spinner" ? <LoadingOverlay message={loadingMessage} /> : null}
			{layout.cellSelection && onCellsChange !== undefined ? (
				<CellEditor key={String(openings)} table={table} onChange={onCellsChange} labels={context.labels} visible={editing} onClose={stopEditing} />
			) : null}
		</View>
	);
}
