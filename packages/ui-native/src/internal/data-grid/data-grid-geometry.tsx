// The native data grid's styles and column geometry: the row / cell / header variants, the grid's constants, how a
// renderer's result is drawn, where each column sits and how the pinned blocks ride the scroll (plan F-10).
//
// **Design:** pure styles and pure geometry (Single Responsibility): `gridGeometry` and `slotStyle` are functions of
// the table and the viewport only, so every layout rule is tested without a gesture; `usePinnedStyles` is the one hook,
// and it only maps the scroll offset to UI-thread styles.

import type { RowData } from "@tanstack/react-table";
import { isNumberPrimitive, isStringPrimitive } from "@workspace/shared";
import { isDataTableUtilityColumnId } from "@workspace/ui-kit-logic";
import { cva } from "class-variance-authority";
import type * as React from "react";
import { Text, type ViewStyle } from "react-native";
import { useAnimatedStyle, type SharedValue } from "react-native-reanimated";

import { itemAt } from "../../lib/array";
import { spreadDataGridSpareWidth, type DataGridColumn, type DataGridTableInstance } from "../../lib/data-grid";

export const dataGridRowVariants = cva("flex-row bg-background", {
	variants: {
		border: { true: "border-b border-border", false: "" },
		striped: { true: "bg-muted/40", false: "" },
		rounded: { true: "rounded-lg", false: "" },
		selected: { true: "bg-primary/5", false: "" },
	},
	defaultVariants: { border: true, striped: false, rounded: false, selected: false },
});

export const dataGridCellVariants = cva("justify-center", {
	variants: {
		dense: { true: "min-h-9 px-2.5 py-1.5", false: "min-h-11 px-3 py-2.5" },
		border: { true: "border-r border-border", false: "" },
		align: { start: "items-start", center: "items-center", end: "items-end" },
		selected: { true: "bg-primary/10", false: "" },
		focused: { true: "border-2 border-primary", false: "" },
	},
	defaultVariants: { dense: false, border: false, align: "start", selected: false, focused: false },
});

export const dataGridHeaderRowVariants = cva("flex-row bg-background", {
	variants: {
		background: { true: "bg-muted/50", false: "" },
		border: { true: "border-b border-border", false: "" },
	},
	defaultVariants: { background: false, border: true },
});

/** The text a cell or header draws when its renderer gives back a plain string or number. */
export const CELL_TEXT = "text-label font-sans text-foreground";
export const HEADER_TEXT = "text-caption font-sans-medium text-muted-foreground";

/** The width a column gets when it has no size of its own (TanStack's default). */
export const DEFAULT_MIN_COLUMN_SIZE = 48;
export const DEFAULT_MAX_COLUMN_SIZE = 640;
/** One screen-reader step of a column's width. */
export const RESIZE_STEP = 16;
/** How far a finger moves before a press on a header becomes a drag. */
export const DRAG_SLOP = 6;
/** How many columns past the edges a virtualised row draws. */
export const COLUMN_OVERSCAN = 2;
/** Placeholder rows when the table has no page size. */
export const DEFAULT_SKELETON_ROWS = 5;
/** How often the scroll offset reaches the JS thread for virtualised columns (ms). */
export const SCROLL_EVENT_THROTTLE_MS = 16;
/** How close to the end of a virtualised list the next page is asked for (a fraction of its height). */
export const END_REACHED_THRESHOLD = 0.5;

/** A renderer's result as something a View can hold: text and numbers in a `Text`. */
export function drawable(node: React.ReactNode, className: string): React.ReactNode {
	return isStringPrimitive(node) || isNumberPrimitive(node) ? (
		<Text numberOfLines={1} className={className}>
			{node}
		</Text>
	) : (
		node
	);
}

/** Where each drawn column sits: its width, and which block it is in. */
export interface ColumnSlot<TData extends RowData> {
	readonly column: DataGridColumn<TData>;
	readonly width: number;
	readonly region: "start" | "center" | "end";
}

/** The drawn columns in their three blocks, and their total width. */
export interface GridGeometry<TData extends RowData> {
	readonly start: readonly ColumnSlot<TData>[];
	readonly center: readonly ColumnSlot<TData>[];
	readonly end: readonly ColumnSlot<TData>[];
	readonly total: number;
}

/** The window of scrolling columns a virtualised row draws, with the room it leaves before and after. */
export interface GridColumnWindow {
	readonly start: number;
	readonly end: number;
	readonly before: number;
	readonly after: number;
}

/**
 * Each drawn column's slot. The viewport's spare width is shared so the grid always spans it: among the
 * `meta.autoSize` columns when there are any, else among every unpinned data column (never a utility column), each in
 * proportion to its own width, so the columns spread out evenly and keep the widths they were given relative to each
 * other. Pinned columns keep their size.
 */
export function gridGeometry<TData extends RowData>(table: DataGridTableInstance<TData>, viewport: number): GridGeometry<TData> {
	const slot =
		(region: ColumnSlot<TData>["region"]) =>
		(column: DataGridColumn<TData>): ColumnSlot<TData> => ({ column, width: column.getSize(), region });
	const start = table.getStartVisibleLeafColumns().map(slot("start"));
	const center = table.getCenterVisibleLeafColumns().map(slot("center"));
	const end = table.getEndVisibleLeafColumns().map(slot("end"));
	const hasAutoSize = [...start, ...center, ...end].some((entry): boolean => entry.column.columnDef.meta?.autoSize === true);
	const grows = (entry: ColumnSlot<TData>): boolean =>
		hasAutoSize ? entry.column.columnDef.meta?.autoSize === true : entry.region === "center" && !isDataTableUtilityColumnId(entry.column.id);
	const all = [...start, ...center, ...end];
	const widths = spreadDataGridSpareWidth(
		all.map((entry) => ({ width: entry.width, grows: grows(entry) })),
		viewport,
	);
	// `widths` lines up with `all`, so a region's columns start at the count of the regions before it.
	const growFrom =
		(first: number) =>
		(entry: ColumnSlot<TData>, position: number): ColumnSlot<TData> => ({ ...entry, width: itemAt(widths, first + position, entry.width) });
	const grown = { start: start.map(growFrom(0)), center: center.map(growFrom(start.length)), end: end.map(growFrom(start.length + center.length)) };
	const total = [...grown.start, ...grown.center, ...grown.end].reduce((sum: number, entry): number => sum + entry.width, 0);
	return { ...grown, total };
}

/** Every drawn column's slot, start block first. */
export function allSlotsOf<TData extends RowData>(geometry: GridGeometry<TData>): readonly ColumnSlot<TData>[] {
	return [...geometry.start, ...geometry.center, ...geometry.end];
}

/** The scrolling block's slots a row draws: all of them, or only the virtualised window. */
export function centerSlotsOf<TData extends RowData>(geometry: GridGeometry<TData>, window: GridColumnWindow | undefined): readonly ColumnSlot<TData>[] {
	return window === undefined ? geometry.center : geometry.center.slice(window.start, window.end + 1);
}

/** The style that places a column: a fixed width, or a share of the width under `width: "auto"`. */
export function slotStyle(width: number, auto: boolean): { readonly width: number } | { readonly flexGrow: number; readonly flexBasis: number } {
	return auto ? { flexGrow: width, flexBasis: 0 } : { width };
}

type PinStyle = ReturnType<typeof useAnimatedStyle<ViewStyle>>;

/** The pinned blocks' offsets: the start block rides the scroll; the end block rides it less the overflow. */
export interface PinnedStyles {
	readonly start: PinStyle;
	readonly end: PinStyle;
	/** A line as wide as the view (an expanded row, the empty message), kept in view as the columns scroll. */
	readonly span: PinStyle;
}

/** The pinned blocks' UI-thread styles for the current scroll offset. */
export function usePinnedStyles(scrollX: SharedValue<number>, overflow: number, viewport: number, auto: boolean): PinnedStyles {
	const start = useAnimatedStyle((): ViewStyle => ({ transform: [{ translateX: scrollX.value }], zIndex: 1 }));
	const end = useAnimatedStyle((): ViewStyle => ({ transform: [{ translateX: scrollX.value - overflow }], zIndex: 1 }));
	// Under an auto layout nothing scrolls sideways: the line only takes the view's width.
	const span = useAnimatedStyle((): ViewStyle => ({ width: viewport, transform: [{ translateX: auto ? 0 : scrollX.value }] }));
	return { start, end, span };
}
