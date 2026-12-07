// The native data grid table's hooks: the sideways scroll and column geometry, dragging a column, picking cells,
// opening the cell editor, reordering rows and fetching the next page (plan F-10: split from components/data-grid.tsx).
//
// **Design:** one hook per behaviour (Single Responsibility), composed by `GridTable`. Each writes only through the
// caller's TanStack table or the caller's callbacks (Dependency Inversion: the grid owns no data), so a behaviour can
// change without touching the others (Open/Closed).

import type { RowData } from "@tanstack/react-table";
import * as React from "react";
import type { LayoutChangeEvent } from "react-native";
import { useAnimatedScrollHandler, useSharedValue, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import type { SortableMove } from "../../components/sortable";
import { dataGridColumnWindow, dataGridDropIndex, dataGridMovedColumnOrder, type DataGridTableInstance } from "../../lib/data-grid";
import type { DataGridRowMove } from "./data-grid-context";
import { COLUMN_OVERSCAN, gridGeometry, usePinnedStyles, type GridColumnWindow, type GridGeometry, type PinnedStyles } from "./data-grid-geometry";
import type { ColumnDrag } from "./data-grid-header";
import type { SelectionHandlers } from "./data-grid-rows";

/** The grid's measured width, its sideways scroll, and where its columns sit. */
export interface GridScroll<TData extends RowData> {
	readonly viewport: number;
	readonly measure: (event: LayoutChangeEvent) => void;
	readonly onScroll: ReturnType<typeof useAnimatedScrollHandler>;
	readonly geometry: GridGeometry<TData>;
	readonly pinned: PinnedStyles;
	/** The scrolling columns a virtualised row draws; `undefined` when every column is drawn. */
	readonly window: GridColumnWindow | undefined;
}

/** The scroll offset on the UI thread; with virtualised columns it also reaches the JS thread to move the window. */
function useScrollHandler(scrollX: SharedValue<number>, virtualizeColumns: boolean, setOffset: (offset: number) => void): ReturnType<typeof useAnimatedScrollHandler> {
	return useAnimatedScrollHandler({
		onScroll: (event): void => {
			scrollX.set(event.contentOffset.x);
			if (virtualizeColumns) {
				scheduleOnRN(setOffset, event.contentOffset.x);
			}
		},
	});
}

/**
 * Measures the grid, follows its sideways scroll and lays its columns out: the pinned blocks ride the scroll on the UI
 * thread, and with `virtualizeColumns` only the scrolling columns in view (plus an overscan) are drawn.
 */
export function useGridScroll<TData extends RowData>(table: DataGridTableInstance<TData>, virtualizeColumns: boolean, auto: boolean): GridScroll<TData> {
	const [viewport, setViewport] = React.useState(0);
	const [offset, setOffset] = React.useState(0);
	const scrollX = useSharedValue(0);
	const geometry = gridGeometry(table, viewport);
	const pinned = usePinnedStyles(scrollX, geometry.total - viewport, viewport, auto);
	const onScroll = useScrollHandler(scrollX, virtualizeColumns, setOffset);
	const measure = React.useCallback((event: LayoutChangeEvent): void => {
		setViewport(event.nativeEvent.layout.width);
	}, []);
	const window = virtualizeColumns
		? dataGridColumnWindow(
				geometry.center.map((slot): number => slot.width),
				offset,
				viewport - geometry.start.reduce((sum: number, slot): number => sum + slot.width, 0),
				COLUMN_OVERSCAN,
			)
		: undefined;
	return { viewport, measure, onScroll, geometry, pinned, window };
}

/** A column drag in progress, and its move / drop handlers. */
export interface ColumnDragControls {
	readonly drag: ColumnDrag | null;
	readonly dragMove: (columnId: string, dx: number) => void;
	readonly dragEnd: (columnId: string, dx: number) => void;
}

/** Dragging a header: the column follows the finger, and the drop moves it to the place it was dropped over. */
export function useColumnDrag<TData extends RowData>(table: DataGridTableInstance<TData>): ColumnDragControls {
	const [drag, setDrag] = React.useState<ColumnDrag | null>(null);
	const dragMove = React.useCallback((columnId: string, dx: number): void => {
		setDrag(dx === 0 ? null : { columnId, dx });
	}, []);
	const dragEnd = React.useCallback(
		(columnId: string, dx: number): void => {
			setDrag(null);
			const center = table.getCenterVisibleLeafColumns();
			const from = center.findIndex((column): boolean => column.id === columnId);
			const to = dataGridDropIndex(
				center.map((column): number => column.getSize()),
				from,
				dx,
			);
			const order = dataGridMovedColumnOrder(table, columnId, to - from);
			if (order !== null) {
				table.setColumnOrder([...order]);
			}
		},
		[table],
	);
	return { drag, dragMove, dragEnd };
}

/** Cell picking: a tap picks one cell; a long press stretches the pick from the focused cell. Off without `cellSelection`. */
export function useCellSelectionHandlers<TData extends RowData>(table: DataGridTableInstance<TData>, enabled: boolean): SelectionHandlers | undefined {
	return React.useMemo(
		(): SelectionHandlers | undefined =>
			enabled
				? {
						onSelect: (rowId: string, columnId: string): void => {
							table.selectCellRange({ anchorRowId: rowId, anchorColumnId: columnId, focusRowId: rowId, focusColumnId: columnId });
							table.setFocusedCell(rowId, columnId);
						},
						onExtend: (rowId: string, columnId: string): void => {
							const focused = table.getFocusedCell();
							table.selectCellRange({
								anchorRowId: focused?.row.id ?? rowId,
								anchorColumnId: focused?.column.id ?? columnId,
								focusRowId: rowId,
								focusColumnId: columnId,
							});
						},
					}
				: undefined,
		[enabled, table],
	);
}

/** The cell editor's state: open or not, and how many times it has opened (its key, so each opening starts fresh). */
export interface CellEditing {
	readonly editing: boolean;
	readonly openings: number;
	readonly startEditing: () => void;
	readonly stopEditing: () => void;
}

/** Opens and closes the focused cell's editor sheet. */
export function useCellEditing(): CellEditing {
	const [editing, setEditing] = React.useState(false);
	const [openings, setOpenings] = React.useState(0);
	const startEditing = React.useCallback((): void => {
		setOpenings((count: number): number => count + 1);
		setEditing(true);
	}, []);
	const stopEditing = React.useCallback((): void => {
		setEditing(false);
	}, []);
	return { editing, openings, startEditing, stopEditing };
}

/** The wiring a `Sortable` of rows needs. */
export interface RowReorderControls {
	readonly commitReorder: (order: readonly string[], move: SortableMove) => void;
	readonly ignoreOrder: () => void;
	readonly identity: (id: string) => string;
}

/** A finished row drag is reported as a `DataGridRowMove`; the order itself is the caller's to keep. */
export function useRowReorder(onRowReorder: ((move: DataGridRowMove) => void) | undefined): RowReorderControls {
	const commitReorder = React.useCallback(
		(_order: readonly string[], move: SortableMove): void => {
			onRowReorder?.({ rowId: move.id, from: move.activeIndex, to: move.overIndex });
		},
		[onRowReorder],
	);
	const ignoreOrder = React.useCallback((): void => undefined, []);
	const identity = React.useCallback((id: string): string => id, []);
	return { commitReorder, ignoreOrder, identity };
}

/** Asks for the next page at the end of a virtualised list, only when there is more and none is on its way. */
export function useFetchMore(onFetchMore: (() => void) | undefined, hasMore: boolean, isFetchingMore: boolean): () => void {
	return React.useCallback((): void => {
		if (onFetchMore !== undefined && hasMore && !isFetchingMore) {
			onFetchMore();
		}
	}, [hasMore, isFetchingMore, onFetchMore]);
}
