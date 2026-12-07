// The web kit's `DataGrid` for a phone: a low-level grid over a TanStack table the caller owns
// (`useTable({ features: dataGridFeatures, … })`, its state controlled or not, its data). `DataGrid` publishes one
// table, its layout and its copy to the parts under it: `DataGridTable` draws it, and `DataGridPagination`,
// `DataGridColumnHeader`, `DataGridColumnVisibility` and the row controls (`DataGridRowSelect`, `DataGridRowExpand`,
// `DataGridRowPin`, `DataGridRowHandle`) are in `data-grid-parts.tsx`. The grid never writes data: edits reach the
// caller through `onCellsChange`, a moved row through `onRowReorder`.
//
// On a phone the grid scrolls sideways; columns pinned to either edge stay put (their cells ride the scroll offset on
// the UI thread). A tap on a row reports it; with `cellSelection` a tap picks a cell and a long press stretches the
// pick into a block, and a bar offers copy, paste, fill down or right, clear and edit. Headers drag their width
// (`columnsResizable`) and their place (`columnsDraggable`) with a finger, and screen readers get the same as actions.
//
// One React context serves every row type: TanStack declares `TData` invariant, so the context carries the row-type
// free half of the grid plus `withGrid`, a visitor that hands the typed table to a generic function (no cast).
//
// **Design (plan F-10):** this file is the public façade: the root that provides the context, the container, and
// `DataGridTable`, which visits the typed grid. The context, geometry and styles, header, rows, cell selection, the
// table's hooks and its view live in `internal/data-grid/`, one concern per file (Single Responsibility). Every public
// name is re-exported here, so no consumer import moves.

import type { RowData } from "@tanstack/react-table";
import { cva } from "class-variance-authority";
import * as React from "react";
import { View, type ViewInstance } from "react-native";

import {
	DataGridContext,
	useDataGrid,
	type DataGridContextValue,
	type DataGridGridVisitor,
	type DataGridLoadingMode,
	type DataGridRowMove,
	type DataGridTypedGrid,
} from "../internal/data-grid/data-grid-context";
import { GridTable, type DataGridTableProps } from "../internal/data-grid/data-grid-table";
import { cn } from "../lib/cn";
import {
	DEFAULT_DATA_GRID_LABELS,
	resolveDataGridLayout,
	type DataGridCellsChangeDetails,
	type DataGridCopyDetails,
	type DataGridTableInstance,
	type DataGridTableLayout,
	type NativeDataGridLabels,
} from "../lib/data-grid";
import { memo } from "../lib/generic-memo";

export {
	useDataGrid,
	type DataGridContextValue,
	type DataGridGridVisitor,
	type DataGridLoadingMode,
	type DataGridRowMove,
	type DataGridTypedGrid,
} from "../internal/data-grid/data-grid-context";
export { dataGridCellVariants, dataGridHeaderRowVariants, dataGridRowVariants } from "../internal/data-grid/data-grid-geometry";
export type { DataGridFootCell, DataGridFootRow } from "../internal/data-grid/data-grid-rows";
export type { DataGridTableProps } from "../internal/data-grid/data-grid-table";

export const dataGridVariants = cva("w-full");

export interface DataGridProps<TData extends RowData> {
	/** The grid's root view (a prop, React 19: the root keeps its row type, which `forwardRef` would erase). */
	readonly ref?: React.Ref<ViewInstance> | undefined;
	/** The caller's table: `useTable({ features: dataGridFeatures, columns, data, … })`. */
	readonly table: DataGridTableInstance<TData>;
	/** Every record (all pages; the server's total for a server-side grid), for the pager. */
	readonly recordCount: number;
	readonly children?: React.ReactNode;
	readonly tableLayout?: DataGridTableLayout | undefined;
	readonly labels?: Partial<NativeDataGridLabels> | undefined;
	readonly isLoading?: boolean | undefined;
	readonly loadingMode?: DataGridLoadingMode | undefined;
	readonly loadingMessage?: string | undefined;
	readonly emptyMessage?: React.ReactNode;
	/** A row was tapped. */
	readonly onRowPress?: ((row: TData) => void) | undefined;
	/** A row was dragged to a new place (`rowsDraggable`): the caller reorders its data. */
	readonly onRowReorder?: ((move: DataGridRowMove) => void) | undefined;
	/** Cells to write (paste, fill, clear, edit): the caller writes them to its rows. */
	readonly onCellsChange?: ((details: DataGridCellsChangeDetails<TData>) => void) | undefined;
	/** The selection as text, to put on the clipboard (the kit never touches it: expo-clipboard's `setStringAsync`). */
	readonly onCellsCopy?: ((details: DataGridCopyDetails) => void) | undefined;
	/** Reads the clipboard for Paste (expo-clipboard's `getStringAsync`); without it there is no Paste. */
	readonly readClipboard?: (() => Promise<string>) | undefined;
	readonly className?: string | undefined;
	readonly testID?: string | undefined;
}

/** The grid: holds the caller's table for its parts (`DataGridContainer`, `DataGridTable`, the pager…) inside it. */
function DataGridRoot<TData extends RowData>({
	ref,
	table,
	recordCount,
	children,
	tableLayout,
	labels,
	isLoading = false,
	loadingMode = "skeleton",
	loadingMessage,
	emptyMessage,
	onRowPress,
	onRowReorder,
	onCellsChange,
	onCellsCopy,
	readClipboard,
	className,
	testID,
}: DataGridProps<TData>): React.JSX.Element {
	const tableState = table.state;
	const value = React.useMemo((): DataGridContextValue => {
		const copy: NativeDataGridLabels = { ...DEFAULT_DATA_GRID_LABELS, ...labels };
		const typed: DataGridTypedGrid<TData> = { table, onRowPress, onCellsChange };
		return {
			layout: resolveDataGridLayout(tableLayout),
			labels: copy,
			recordCount,
			isLoading,
			loadingMode,
			loadingMessage: loadingMessage ?? copy.loading,
			emptyMessage: emptyMessage ?? copy.empty,
			onRowReorder,
			onCellsCopy,
			readClipboard,
			tableState,
			withGrid: <TResult,>(visitor: DataGridGridVisitor<TResult>): TResult => visitor.visit(typed),
		};
	}, [
		emptyMessage,
		isLoading,
		labels,
		loadingMessage,
		loadingMode,
		onCellsChange,
		onCellsCopy,
		onRowPress,
		onRowReorder,
		readClipboard,
		recordCount,
		table,
		tableLayout,
		tableState,
	]);
	return (
		<DataGridContext.Provider value={value}>
			<View ref={ref} testID={testID} className={cn(dataGridVariants(), className)}>
				{children}
			</View>
		</DataGridContext.Provider>
	);
}

export const DataGrid = memo(DataGridRoot);

export const dataGridContainerVariants = cva("w-full overflow-hidden", {
	variants: { border: { true: "rounded-lg border border-border", false: "" } },
	defaultVariants: { border: true },
});

export interface DataGridContainerProps {
	readonly children: React.ReactNode;
	/** A rounded border around the grid. Default `true`. */
	readonly border?: boolean | undefined;
	readonly className?: string | undefined;
	readonly testID?: string | undefined;
}

/** The grid's frame: a rounded border, its contents clipped to it. */
export const DataGridContainer = React.memo(
	React.forwardRef<ViewInstance, DataGridContainerProps>(function DataGridContainer({ children, border, className, testID }, ref): React.JSX.Element {
		return (
			<View ref={ref} className={cn(dataGridContainerVariants({ border }), className)} testID={testID}>
				{children}
			</View>
		);
	}),
);

/** Draws the grid's table: header, rows, footer, and the selection bar. */
export const DataGridTable = React.memo(
	React.forwardRef<ViewInstance, DataGridTableProps>(function DataGridTable(props, ref): React.JSX.Element {
		const context = useDataGrid();
		const visitor = React.useMemo(
			(): DataGridGridVisitor<React.JSX.Element> => ({
				visit: <TData extends RowData>(grid: DataGridTypedGrid<TData>): React.JSX.Element => <GridTable viewRef={ref} grid={grid} context={context} options={props} />,
			}),
			[context, props, ref],
		);
		return context.withGrid(visitor);
	}),
);
