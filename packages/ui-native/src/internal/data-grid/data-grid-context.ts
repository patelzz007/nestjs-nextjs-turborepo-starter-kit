// The native data grid's context: what `DataGrid` publishes to its parts (plan F-10: split from components/data-grid.tsx).
//
// **Design:** one React context serves every row type. TanStack declares `TData` invariant, so the context carries the
// row-type-free half of the grid plus `withGrid`, a Visitor that hands the typed table to a generic function — the
// parts depend on this abstraction, never on a concrete row type (Dependency Inversion, no cast).

import type { RowData, TableState } from "@tanstack/react-table";
import * as React from "react";

import type {
	DataGridCellsChangeDetails,
	DataGridCopyDetails,
	DataGridFeatures,
	DataGridResolvedTableLayout,
	DataGridTableInstance,
	NativeDataGridLabels,
} from "../../lib/data-grid";

/** A row moved by dragging: its id, where it was and where it went (indexes among the drawn rows). */
export interface DataGridRowMove {
	readonly rowId: string;
	readonly from: number;
	readonly to: number;
}

/** The typed half of the grid, handed to a visitor. */
export interface DataGridTypedGrid<TData extends RowData> {
	readonly table: DataGridTableInstance<TData>;
	readonly onRowPress: ((row: TData) => void) | undefined;
	readonly onCellsChange: ((details: DataGridCellsChangeDetails<TData>) => void) | undefined;
}

/** Works with a grid of any row type. */
export interface DataGridGridVisitor<TResult> {
	visit<TData extends RowData>(grid: DataGridTypedGrid<TData>): TResult;
}

/** How the grid shows that it is loading: placeholder rows (`skeleton`) or a spinner over the rows. */
export type DataGridLoadingMode = "skeleton" | "spinner";

export interface DataGridContextValue {
	readonly layout: DataGridResolvedTableLayout;
	readonly labels: NativeDataGridLabels;
	readonly recordCount: number;
	readonly isLoading: boolean;
	readonly loadingMode: DataGridLoadingMode;
	readonly loadingMessage: string;
	readonly emptyMessage: React.ReactNode;
	readonly onRowReorder: ((move: DataGridRowMove) => void) | undefined;
	readonly onCellsCopy: ((details: DataGridCopyDetails) => void) | undefined;
	readonly readClipboard: (() => Promise<string>) | undefined;
	/** The table's state when the value was made: a new state is a new value, so the parts draw it. */
	readonly tableState: Readonly<TableState<DataGridFeatures>>;
	readonly withGrid: <TResult>(visitor: DataGridGridVisitor<TResult>) => TResult;
}

/** The context `DataGrid` provides; read it through `useDataGrid`. */
export const DataGridContext = React.createContext<DataGridContextValue | null>(null);

/**
 * The grid a part sits in; a part outside `DataGrid` is a mistake and throws.
 *
 * Use it in every grid part (`DataGridTable`, the pager, the row controls) to reach the table and its copy.
 */
export function useDataGrid(): DataGridContextValue {
	const value = React.useContext(DataGridContext);
	if (value === null) {
		throw new Error("Data grid parts must sit inside <DataGrid>.");
	}
	return value;
}
