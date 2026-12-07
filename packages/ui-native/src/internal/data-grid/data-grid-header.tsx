// The native data grid's header: the header row, each column's header cell, its width handle and its drag grip
// (plan F-10: split from components/data-grid.tsx).
//
// **Design:** one component per control (Single Responsibility). Each gesture is wired once, through a
// `PanResponder` for fingers and accessibility actions for screen readers, so both reach the same `table` setters
// (one source of truth). The header row composes the cells and knows nothing about the gestures inside them.

import { flexRender, type Header, type RowData } from "@tanstack/react-table";
import GripVerticalIcon from "lucide-react-native/icons/grip-vertical";
import * as React from "react";
import { PanResponder, View, type AccessibilityActionEvent } from "react-native";
import Animated, { useSharedValue } from "react-native-reanimated";
import { z } from "zod";

import { Icon } from "../../components/icon";
import { cn } from "../../lib/cn";
import {
	clampDataGridColumnSize,
	dataGridColumnLabel,
	dataGridMovedColumnOrder,
	usesDefaultDataGridHeader,
	type DataGridColumn,
	type DataGridFeatures,
	type DataGridTableInstance,
	type NativeDataGridLabels,
} from "../../lib/data-grid";
import type { DataGridContextValue } from "./data-grid-context";
import {
	DEFAULT_MAX_COLUMN_SIZE,
	DEFAULT_MIN_COLUMN_SIZE,
	DRAG_SLOP,
	HEADER_TEXT,
	RESIZE_STEP,
	centerSlotsOf,
	dataGridCellVariants,
	dataGridHeaderRowVariants,
	drawable,
	slotStyle,
	type ColumnSlot,
	type GridColumnWindow,
	type GridGeometry,
	type PinnedStyles,
} from "./data-grid-geometry";

interface ResizeHandleProps<TData extends RowData> {
	readonly table: DataGridTableInstance<TData>;
	readonly column: DataGridColumn<TData>;
	readonly label: string;
}

const RESIZE_ACTIONS: readonly { readonly name: string }[] = [{ name: "increment" }, { name: "decrement" }];

/** The largest width a column may take: its own `maxSize`, or the kit's cap when TanStack's "no limit" stands. */
export function maxColumnSizeOf(maxSize: number | undefined): number {
	// TanStack's own default is "no limit" (the largest safe integer): a phone column stops at the kit's cap instead.
	return maxSize === undefined || maxSize === Number.MAX_SAFE_INTEGER ? DEFAULT_MAX_COLUMN_SIZE : maxSize;
}

/** The strip at a header's end: drag it to set the column's width; screen readers step it. */
function ResizeHandle<TData extends RowData>({ table, column, label }: ResizeHandleProps<TData>): React.JSX.Element {
	// TanStack fills every column's `minSize` (20 when the column sets none); the type keeps it optional, so a caught
	// schema names the kit's stand-in without a branch a built column can take.
	const min = z.number().catch(DEFAULT_MIN_COLUMN_SIZE).parse(column.columnDef.minSize);
	const max = maxColumnSizeOf(column.columnDef.maxSize);
	const size = column.getSize();
	const setSize = React.useCallback(
		(next: number): void => {
			table.setColumnSizing((sizing) => ({ ...sizing, [column.id]: clampDataGridColumnSize(next, min, max) }));
		},
		[column.id, max, min, table],
	);
	// The width the drag started from: each move adds its distance to it.
	const startSize = useSharedValue(0);
	const responder = React.useMemo(
		() =>
			PanResponder.create({
				onStartShouldSetPanResponder: (): boolean => true,
				onPanResponderGrant: (): void => {
					startSize.set(column.getSize());
				},
				onPanResponderMove: (_, gesture): void => {
					setSize(startSize.get() + gesture.dx);
				},
			}),
		[column, setSize, startSize],
	);
	const onAction = React.useCallback(
		(event: AccessibilityActionEvent): void => {
			setSize(column.getSize() + (event.nativeEvent.actionName === "increment" ? RESIZE_STEP : -RESIZE_STEP));
		},
		[column, setSize],
	);
	const accessibilityValue = React.useMemo(() => ({ min, max, now: size }), [max, min, size]);
	return (
		<View
			{...responder.panHandlers}
			accessible
			accessibilityRole="adjustable"
			accessibilityLabel={label}
			accessibilityValue={accessibilityValue}
			accessibilityActions={RESIZE_ACTIONS}
			onAccessibilityAction={onAction}
			hitSlop={DRAG_SLOP}
			className="absolute top-1 right-0 bottom-1 w-1.5 items-center justify-center"
			testID={`data-grid-resize-${column.id}`}>
			<View className="h-4 w-0.5 rounded-full bg-border" />
		</View>
	);
}

interface ColumnGripProps<TData extends RowData> {
	readonly table: DataGridTableInstance<TData>;
	readonly column: DataGridColumn<TData>;
	readonly labels: NativeDataGridLabels;
	readonly onDragMove: (columnId: string, dx: number) => void;
	readonly onDragEnd: (columnId: string, dx: number) => void;
}

/** A column's grip: drag it along the header row to move the column; screen readers move it a place at a time. */
function ColumnGrip<TData extends RowData>({ table, column, labels, onDragMove, onDragEnd }: ColumnGripProps<TData>): React.JSX.Element {
	const responder = React.useMemo(
		() =>
			PanResponder.create({
				onStartShouldSetPanResponder: (): boolean => true,
				onPanResponderTerminationRequest: (): boolean => false,
				onPanResponderMove: (_, gesture): void => {
					onDragMove(column.id, gesture.dx);
				},
				onPanResponderRelease: (_, gesture): void => {
					onDragEnd(column.id, gesture.dx);
				},
				onPanResponderTerminate: (): void => {
					onDragMove(column.id, 0);
				},
			}),
		[column.id, onDragEnd, onDragMove],
	);
	const actions = React.useMemo(
		() => [
			{ name: "moveStart", label: labels.moveColumnStart },
			{ name: "moveEnd", label: labels.moveColumnEnd },
		],
		[labels.moveColumnEnd, labels.moveColumnStart],
	);
	const onAction = React.useCallback(
		(event: AccessibilityActionEvent): void => {
			const order = dataGridMovedColumnOrder(table, column.id, event.nativeEvent.actionName === "moveStart" ? -1 : 1);
			if (order !== null) {
				table.setColumnOrder([...order]);
			}
		},
		[column.id, table],
	);
	return (
		<View
			{...responder.panHandlers}
			accessible
			accessibilityRole="adjustable"
			accessibilityLabel={`${labels.dragToReorder}: ${dataGridColumnLabel(column)}`}
			accessibilityActions={actions}
			onAccessibilityAction={onAction}
			hitSlop={DRAG_SLOP}
			className="-ml-1 size-5 items-center justify-center">
			<Icon icon={GripVerticalIcon} size="xs" colorClassName="accent-muted-foreground" />
		</View>
	);
}

/** A column being dragged along the header row: which one, and how far. */
export interface ColumnDrag {
	readonly columnId: string;
	readonly dx: number;
}

/** What every header cell shares: the table, the grid's copy and layout, and the column-drag wiring. */
export interface HeaderRowContext<TData extends RowData> {
	readonly table: DataGridTableInstance<TData>;
	readonly context: DataGridContextValue;
	readonly auto: boolean;
	readonly drag: ColumnDrag | null;
	readonly onDragMove: (columnId: string, dx: number) => void;
	readonly onDragEnd: (columnId: string, dx: number) => void;
}

interface HeaderCellProps<TData extends RowData> {
	readonly row: HeaderRowContext<TData>;
	readonly header: Header<DataGridFeatures, TData>;
	readonly slot: ColumnSlot<TData>;
}

/** A column's header: what its definition draws, a width handle, and (when columns drag) a drag along the header row. */
function HeaderCell<TData extends RowData>({ row, header, slot }: HeaderCellProps<TData>): React.JSX.Element {
	const { table, context, auto, drag, onDragMove, onDragEnd } = row;
	const { column } = slot;
	const { layout, labels } = context;
	const dragDx = drag?.columnId === column.id ? drag.dx : 0;
	const align = column.columnDef.meta?.align ?? "start";
	const draggable = layout.columnsDraggable && slot.region === "center" && !auto;
	const style = React.useMemo(() => ({ ...slotStyle(slot.width, auto), transform: [{ translateX: dragDx }], zIndex: dragDx === 0 ? 0 : 2 }), [auto, dragDx, slot.width]);
	return (
		<View
			style={style}
			className={cn(dataGridCellVariants({ dense: layout.dense, border: layout.cellBorder, align }), "flex-row items-center gap-1", dragDx === 0 ? "" : "bg-muted")}>
			{draggable ? <ColumnGrip table={table} column={column} labels={labels} onDragMove={onDragMove} onDragEnd={onDragEnd} /> : null}
			<View className="min-w-0 flex-1">
				{usesDefaultDataGridHeader(column) ? drawable(column.id, HEADER_TEXT) : drawable(flexRender(column.columnDef.header, header.getContext()), HEADER_TEXT)}
			</View>
			{layout.columnsResizable && column.getCanResize() && !auto ? (
				<ResizeHandle table={table} column={column} label={labels.resizeColumn(dataGridColumnLabel(column))} />
			) : null}
		</View>
	);
}

interface GridHeaderRowProps<TData extends RowData> {
	readonly row: HeaderRowContext<TData>;
	readonly geometry: GridGeometry<TData>;
	readonly window: GridColumnWindow | undefined;
	readonly pinned: PinnedStyles;
}

/** The header row: the pinned start block, the scrolling headers (only the window when virtualised), the end block. */
export function GridHeaderRow<TData extends RowData>({ row, geometry, window, pinned }: GridHeaderRowProps<TData>): React.JSX.Element {
	const { layout } = row.context;
	const leafHeaders = row.table.getLeafHeaders();
	// Every visible column has a leaf header, so each slot draws exactly the one header of its column.
	const headerOf = (slot: ColumnSlot<TData>): React.JSX.Element[] =>
		leafHeaders
			.filter((header): boolean => header.column.id === slot.column.id)
			.map((header): React.JSX.Element => <HeaderCell key={slot.column.id} row={row} header={header} slot={slot} />);
	const beforeStyle = React.useMemo(() => ({ width: window?.before ?? 0 }), [window?.before]);
	const afterStyle = React.useMemo(() => ({ width: window?.after ?? 0 }), [window?.after]);
	const blockClassName = cn("flex-row", layout.headerBackground ? "bg-muted" : "bg-background");
	return (
		<View className={dataGridHeaderRowVariants({ background: layout.headerBackground, border: layout.headerBorder })}>
			{geometry.start.length === 0 ? null : (
				<Animated.View style={row.auto ? undefined : pinned.start} className={blockClassName}>
					{geometry.start.flatMap(headerOf)}
				</Animated.View>
			)}
			{window === undefined ? null : <View style={beforeStyle} />}
			{centerSlotsOf(geometry, window).flatMap(headerOf)}
			{window === undefined ? null : <View style={afterStyle} />}
			{geometry.end.length === 0 ? null : (
				<Animated.View style={row.auto ? undefined : pinned.end} className={blockClassName}>
					{geometry.end.flatMap(headerOf)}
				</Animated.View>
			)}
		</View>
	);
}
