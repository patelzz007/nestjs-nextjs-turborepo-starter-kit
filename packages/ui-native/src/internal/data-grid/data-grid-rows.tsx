// The native data grid's rows: a body cell, a row with its pinned blocks and expanded detail, a skeleton cell, and
// the footer rows (plan F-10: split from components/data-grid.tsx).
//
// **Design:** presentational components, one per kind of row or cell (Single Responsibility). Cell selection reaches a
// cell only through the small `SelectionHandlers` interface (Interface Segregation): a cell never sees the table's
// selection API, so a grid without `cellSelection` draws plain views.

import { flexRender, type RowData } from "@tanstack/react-table";
import * as React from "react";
import { Pressable, View } from "react-native";
import Animated from "react-native-reanimated";

import { Skeleton } from "../../components/skeleton";
import { cn } from "../../lib/cn";
import { dataGridCellText, dataGridColumnLabel, dataGridValueText, usesDefaultDataGridCell, type DataGridResolvedTableLayout, type DataGridRow } from "../../lib/data-grid";
import type { DataGridContextValue } from "./data-grid-context";
import {
	CELL_TEXT,
	allSlotsOf,
	centerSlotsOf,
	dataGridCellVariants,
	dataGridRowVariants,
	drawable,
	slotStyle,
	type ColumnSlot,
	type GridColumnWindow,
	type GridGeometry,
	type PinnedStyles,
} from "./data-grid-geometry";

/** What a cell does when it is picked (a tap) or the pick is stretched to it (a long press). */
export interface SelectionHandlers {
	readonly onSelect: (rowId: string, columnId: string) => void;
	readonly onExtend: (rowId: string, columnId: string) => void;
}

interface BodyCellProps<TData extends RowData> {
	readonly row: DataGridRow<TData>;
	readonly cell: ReturnType<DataGridRow<TData>["getAllCells"]>[number];
	readonly slot: ColumnSlot<TData>;
	readonly layout: DataGridResolvedTableLayout;
	readonly auto: boolean;
	readonly selection: SelectionHandlers | undefined;
	readonly hint: string;
}

/** One cell: what its column draws; with cell selection, a button that picks it (a long press stretches the pick). */
function BodyCell<TData extends RowData>({ row, cell, slot, layout, auto, selection, hint }: BodyCellProps<TData>): React.JSX.Element {
	const { column } = slot;
	const style = React.useMemo(() => slotStyle(slot.width, auto), [auto, slot.width]);
	const align = column.columnDef.meta?.align ?? "start";
	const selected = selection !== undefined && cell.getIsSelected();
	const focused = selection !== undefined && cell.getIsFocused();
	const select = React.useCallback((): void => {
		selection?.onSelect(row.id, column.id);
	}, [column.id, row.id, selection]);
	const extend = React.useCallback((): void => {
		selection?.onExtend(row.id, column.id);
	}, [column.id, row.id, selection]);
	const className = dataGridCellVariants({ dense: layout.dense, border: layout.cellBorder, align, selected: selected && !focused, focused });
	const content = usesDefaultDataGridCell(column)
		? drawable(dataGridValueText(cell.getValue()), CELL_TEXT)
		: drawable(flexRender(column.columnDef.cell, cell.getContext()), CELL_TEXT);
	if (selection === undefined) {
		return (
			<View style={style} className={className}>
				{content}
			</View>
		);
	}
	const accessibilityState = { selected };
	return (
		<Pressable
			style={style}
			className={className}
			onPress={select}
			onLongPress={extend}
			accessibilityRole="button"
			accessibilityLabel={`${dataGridColumnLabel(column)}, ${dataGridCellText(column, row)}`}
			accessibilityState={accessibilityState}
			accessibilityHint={hint}>
			{content}
		</Pressable>
	);
}

/** A row's name for a screen reader: its first drawn column's value. */
export function rowName<TData extends RowData>(row: DataGridRow<TData>, geometry: GridGeometry<TData>): string {
	const first = allSlotsOf(geometry).find((slot): boolean => slot.column.accessorFn !== undefined);
	return first === undefined ? row.id : dataGridCellText(first.column, row);
}

/** An expanded row's detail: what the first column with `meta.expandedContent` draws for it. */
export function expandedDetailOf<TData extends RowData>(row: DataGridRow<TData>): React.ReactNode {
	if (!row.getIsExpanded()) {
		return undefined;
	}
	return row
		.getVisibleCells()
		.find((cell): boolean => cell.column.columnDef.meta?.expandedContent !== undefined)
		?.column.columnDef.meta?.expandedContent?.(row.original);
}

/** What every row shares: the grid's columns and context, the pinned styles, the column window and the handlers. */
export interface GridRowContext<TData extends RowData> {
	readonly geometry: GridGeometry<TData>;
	readonly context: DataGridContextValue;
	readonly pinned: PinnedStyles;
	readonly auto: boolean;
	readonly window: GridColumnWindow | undefined;
	readonly onRowPress: ((row: TData) => void) | undefined;
	readonly selection: SelectionHandlers | undefined;
}

interface GridRowProps<TData extends RowData> {
	readonly row: DataGridRow<TData>;
	readonly index: number;
	readonly shared: GridRowContext<TData>;
}

/** One row: the start block, the scrolling cells (only the window when columns are virtualised), the end block, and its detail when expanded. */
export function GridRow<TData extends RowData>({ row, index, shared }: GridRowProps<TData>): React.JSX.Element {
	const { geometry, context, pinned, auto, window, onRowPress, selection } = shared;
	const { layout } = context;
	const press = React.useCallback((): void => {
		onRowPress?.(row.original);
	}, [onRowPress, row]);
	// Every visible column has a cell in every row, so each slot draws exactly the one cell of its column.
	const cellOf = (slot: ColumnSlot<TData>): React.JSX.Element[] =>
		row
			.getAllCells()
			.filter((cell): boolean => cell.column.id === slot.column.id)
			.map((cell): React.JSX.Element => (
				<BodyCell key={slot.column.id} row={row} cell={cell} slot={slot} layout={layout} auto={auto} selection={selection} hint={context.labels.extendSelectionHint} />
			));
	const beforeStyle = React.useMemo(() => ({ width: window?.before ?? 0 }), [window?.before]);
	const afterStyle = React.useMemo(() => ({ width: window?.after ?? 0 }), [window?.after]);
	const detail = expandedDetailOf(row);
	const rowClassName = dataGridRowVariants({
		border: layout.rowBorder,
		striped: layout.stripped && index % 2 === 1,
		rounded: layout.rowRounded,
		selected: row.getIsSelected(),
	});
	const cells = (
		<>
			{geometry.start.length === 0 ? null : (
				<Animated.View style={auto ? undefined : pinned.start} className={cn("flex-row bg-background", rowClassName)}>
					{geometry.start.flatMap(cellOf)}
				</Animated.View>
			)}
			{window === undefined ? null : <View style={beforeStyle} />}
			{centerSlotsOf(geometry, window).flatMap(cellOf)}
			{window === undefined ? null : <View style={afterStyle} />}
			{geometry.end.length === 0 ? null : (
				<Animated.View style={auto ? undefined : pinned.end} className={cn("flex-row bg-background", rowClassName)}>
					{geometry.end.flatMap(cellOf)}
				</Animated.View>
			)}
		</>
	);
	return (
		<View>
			{onRowPress === undefined ? (
				<View className={rowClassName}>{cells}</View>
			) : (
				<Pressable onPress={press} className={rowClassName} accessibilityRole="button" accessibilityLabel={rowName(row, geometry)}>
					{cells}
				</Pressable>
			)}
			{detail === undefined || detail === null ? null : (
				<Animated.View style={pinned.span} className="border-b border-border bg-muted/30">
					{drawable(detail, CELL_TEXT)}
				</Animated.View>
			)}
		</View>
	);
}

interface SkeletonCellProps<TData extends RowData> {
	readonly slot: ColumnSlot<TData>;
	readonly layout: DataGridResolvedTableLayout;
	readonly auto: boolean;
}

/** A loading placeholder in a column's slot: the column's own `meta.skeleton`, or a bar. */
export function SkeletonCell<TData extends RowData>({ slot, layout, auto }: SkeletonCellProps<TData>): React.JSX.Element {
	const style = React.useMemo(() => slotStyle(slot.width, auto), [auto, slot.width]);
	return (
		<View style={style} className={dataGridCellVariants({ dense: layout.dense, border: layout.cellBorder })}>
			{slot.column.columnDef.meta?.skeleton ?? <Skeleton className="h-3.5 w-2/3 rounded" />}
		</View>
	);
}

/** One footer cell: what it draws, and how many columns it spans (default 1). */
export interface DataGridFootCell {
	readonly key: string;
	readonly span?: number | undefined;
	readonly content?: React.ReactNode;
	readonly align?: "start" | "center" | "end" | undefined;
}

/** A footer row: its cells, left to right, spanning the drawn columns. */
export interface DataGridFootRow {
	readonly key: string;
	readonly cells: readonly DataGridFootCell[];
}

/** A footer cell placed over the columns it spans: the cell and its total width. */
export interface PlacedFootCell {
	readonly cell: DataGridFootCell;
	readonly width: number;
}

/** Lays a footer row's cells over the drawn columns, left to right, each as wide as the columns it spans. */
export function placeFootCells<TData extends RowData>(row: DataGridFootRow, geometry: GridGeometry<TData>): readonly PlacedFootCell[] {
	const slots = allSlotsOf(geometry);
	return row.cells.reduce<{ readonly next: number; readonly cells: readonly PlacedFootCell[] }>(
		(state, cell) => {
			const span = Math.max(1, cell.span ?? 1);
			const width = slots.slice(state.next, state.next + span).reduce((sum: number, slot): number => sum + slot.width, 0);
			return { next: state.next + span, cells: [...state.cells, { cell, width }] };
		},
		{ next: 0, cells: [] },
	).cells;
}

interface FootRowProps<TData extends RowData> {
	readonly row: DataGridFootRow;
	readonly geometry: GridGeometry<TData>;
	readonly layout: DataGridResolvedTableLayout;
	readonly auto: boolean;
}

/** A footer row: each cell as wide as the columns it spans. */
export function FootRow<TData extends RowData>({ row, geometry, layout, auto }: FootRowProps<TData>): React.JSX.Element {
	return (
		<View className={cn("flex-row border-t border-border", layout.footerBackground ? "bg-muted/50" : "bg-background")}>
			{placeFootCells(row, geometry).map(({ cell, width }): React.JSX.Element => (
				<FootCell key={cell.key} cell={cell} width={width} layout={layout} auto={auto} />
			))}
		</View>
	);
}

interface FootCellProps {
	readonly cell: DataGridFootCell;
	readonly width: number;
	readonly layout: DataGridResolvedTableLayout;
	readonly auto: boolean;
}

/** One footer cell, in the width of the columns it spans. */
function FootCell({ cell, width, layout, auto }: FootCellProps): React.JSX.Element {
	const style = React.useMemo(() => slotStyle(width, auto), [auto, width]);
	return (
		<View style={style} className={dataGridCellVariants({ dense: layout.dense, border: layout.cellBorder, align: cell.align ?? "start" })}>
			{drawable(cell.content, cn(CELL_TEXT, "font-sans-medium"))}
		</View>
	);
}
