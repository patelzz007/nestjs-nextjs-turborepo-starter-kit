// The native data grid's cell selection controls: the bar over a selection (count, copy, paste, fill, clear, edit)
// and the focused cell's editor sheet (plan F-10: split from components/data-grid.tsx).
//
// **Design:** the grid never writes data. Every action builds a `DataGridCellsChangeDetails` and hands it to the
// caller's `onCellsChange` (Dependency Inversion: the caller owns the rows); copy and paste reach the clipboard only
// through the caller's `onCellsCopy` / `readClipboard` ports. One small component per action (Single Responsibility).

import type { CellSelectionBounds, RowData } from "@tanstack/react-table";
import { parseDataGridClipboardText, tileDataGridClipboardBlock } from "@workspace/ui-kit-logic";
import * as React from "react";
import { Text, View } from "react-native";

import { BottomSheet } from "../../components/bottom-sheet";
import { Button } from "../../components/button";
import { Input } from "../../components/input";
import { itemAt } from "../../lib/array";
import {
	dataGridCellsChange,
	dataGridCellText,
	dataGridColumnLabel,
	dataGridCopyDetails,
	dataGridDisplayColumns,
	isDataGridCellWritable,
	type DataGridCellsChangeDetails,
	type DataGridCopyDetails,
	type DataGridTableInstance,
	type NativeDataGridLabels,
} from "../../lib/data-grid";
import type { DataGridContextValue, DataGridTypedGrid } from "./data-grid-context";

interface SelectionTarget<TData extends RowData> {
	readonly table: DataGridTableInstance<TData>;
	readonly bounds: CellSelectionBounds;
}

/** A block of text written over the selection, repeated to fill it. */
export function tiled(block: readonly (readonly string[])[], bounds: CellSelectionBounds): string[][] {
	return tileDataGridClipboardBlock(block, bounds.maxRowIndex - bounds.minRowIndex + 1, bounds.maxColumnIndex - bounds.minColumnIndex + 1);
}

/**
 * Where a paste lands: one picked cell takes the whole copied block from there (clipped to the grid's edges); a
 * picked block takes the copy repeated across it.
 */
export function pasteTargetOf<TData extends RowData>(
	table: DataGridTableInstance<TData>,
	bounds: CellSelectionBounds,
	block: readonly (readonly string[])[],
): CellSelectionBounds {
	const single = bounds.maxRowIndex === bounds.minRowIndex && bounds.maxColumnIndex === bounds.minColumnIndex;
	if (!single) {
		return bounds;
	}
	const firstLine = itemAt(block, 0, []);
	return {
		...bounds,
		maxRowIndex: Math.min(table.getRowsInDisplayOrder().length - 1, bounds.minRowIndex + block.length - 1),
		maxColumnIndex: Math.min(dataGridDisplayColumns(table).length - 1, bounds.minColumnIndex + firstLine.length - 1),
	};
}

interface CopyButtonProps<TData extends RowData> extends SelectionTarget<TData> {
	readonly onCopy: (details: DataGridCopyDetails) => void;
	readonly label: string;
}

/** Copy: hands the selection as text to the caller's clipboard port. */
function CopyButton<TData extends RowData>({ table, bounds, onCopy, label }: CopyButtonProps<TData>): React.JSX.Element {
	const copy = React.useCallback((): void => {
		onCopy(dataGridCopyDetails(table, bounds));
	}, [bounds, onCopy, table]);
	return <Button label={label} variant="outline" size="xs" onPress={copy} />;
}

interface PasteButtonProps<TData extends RowData> extends SelectionTarget<TData> {
	readonly onChange: (details: DataGridCellsChangeDetails<TData>) => void;
	readonly read: () => Promise<string>;
	readonly label: string;
}

/** Paste: one picked cell takes the whole copied block from there; a picked block takes the copy repeated across it. */
function PasteButton<TData extends RowData>({ table, bounds, onChange, read, label }: PasteButtonProps<TData>): React.JSX.Element {
	const paste = React.useCallback((): void => {
		read()
			.then((text: string): void => {
				const block = parseDataGridClipboardText(text);
				const target = pasteTargetOf(table, bounds, block);
				onChange(dataGridCellsChange(table, target, tiled(block, target), "paste"));
			})
			// An unreadable clipboard pastes nothing: the cells stay as they were, which is what the person sees.
			.catch((): void => undefined);
	}, [bounds, onChange, read, table]);
	return <Button label={label} variant="outline" size="xs" onPress={paste} />;
}

interface EditActionsProps<TData extends RowData> extends SelectionTarget<TData> {
	readonly onChange: (details: DataGridCellsChangeDetails<TData>) => void;
	readonly readClipboard: (() => Promise<string>) | undefined;
	readonly labels: NativeDataGridLabels;
	readonly editable: boolean;
	readonly onEdit: () => void;
}

/** The writes: paste (with a clipboard reader), fill down or right, clear, and edit the focused cell. */
function EditActions<TData extends RowData>({ table, bounds, onChange, readClipboard, labels, editable, onEdit }: EditActionsProps<TData>): React.JSX.Element {
	const fill = React.useCallback(
		(direction: "down" | "right"): void => {
			const source = dataGridCopyDetails(table, direction === "down" ? { ...bounds, maxRowIndex: bounds.minRowIndex } : { ...bounds, maxColumnIndex: bounds.minColumnIndex });
			onChange(dataGridCellsChange(table, bounds, tiled(parseDataGridClipboardText(source.text), bounds), "fill"));
		},
		[bounds, onChange, table],
	);
	const fillDown = React.useCallback((): void => {
		fill("down");
	}, [fill]);
	const fillRight = React.useCallback((): void => {
		fill("right");
	}, [fill]);
	const clear = React.useCallback((): void => {
		onChange(dataGridCellsChange(table, bounds, [], "clear"));
	}, [bounds, onChange, table]);
	return (
		<>
			{readClipboard === undefined ? null : <PasteButton table={table} bounds={bounds} onChange={onChange} read={readClipboard} label={labels.pasteCells} />}
			<Button label={labels.fillDown} variant="outline" size="xs" onPress={fillDown} disabled={bounds.maxRowIndex === bounds.minRowIndex} />
			<Button label={labels.fillRight} variant="outline" size="xs" onPress={fillRight} disabled={bounds.maxColumnIndex === bounds.minColumnIndex} />
			<Button label={labels.clearCells} variant="outline" size="xs" onPress={clear} />
			{editable ? <Button label={labels.editCell} variant="outline" size="xs" onPress={onEdit} /> : null}
		</>
	);
}

interface SelectionBarProps<TData extends RowData> {
	readonly grid: DataGridTypedGrid<TData>;
	readonly context: DataGridContextValue;
	readonly onEdit: () => void;
}

/** The bar over a cell selection: how many cells, and what the caller lets people do with them. */
export function SelectionBar<TData extends RowData>({ grid, context, onEdit }: SelectionBarProps<TData>): React.JSX.Element | null {
	const { table, onCellsChange } = grid;
	const { labels, onCellsCopy, readClipboard } = context;
	const done = React.useCallback((): void => {
		table.setCellSelection([]);
	}, [table]);
	const count = table.getSelectedCellCount();
	const bounds = table.getCellSelectionBounds().at(0);
	if (count === 0 || bounds === undefined) {
		return null;
	}
	const focused = table.getFocusedCell();
	const editable = focused !== undefined && isDataGridCellWritable(focused.column, focused.row);
	return (
		<View accessibilityLiveRegion="polite" className="flex-row flex-wrap items-center gap-2 border-b border-border bg-muted/40 px-3 py-2">
			<Text className="text-caption font-sans-medium mr-auto text-foreground">{labels.selectionBarCount(count)}</Text>
			{onCellsCopy === undefined ? null : <CopyButton table={table} bounds={bounds} onCopy={onCellsCopy} label={labels.copyCells} />}
			{onCellsChange === undefined ? null : (
				<EditActions table={table} bounds={bounds} onChange={onCellsChange} readClipboard={readClipboard} labels={labels} editable={editable} onEdit={onEdit} />
			)}
			<Button label={labels.selectionBarClear} accessibilityLabel={labels.clearSelection} variant="ghost" size="xs" onPress={done} />
		</View>
	);
}

interface CellEditorProps<TData extends RowData> {
	readonly table: DataGridTableInstance<TData>;
	readonly onChange: (details: DataGridCellsChangeDetails<TData>) => void;
	readonly labels: NativeDataGridLabels;
	readonly visible: boolean;
	readonly onClose: () => void;
}

/** The focused cell's text in a sheet: Save writes it through the column's `parse`. Nothing without a focused cell. */
export function CellEditor<TData extends RowData>({ table, onChange, labels, visible, onClose }: CellEditorProps<TData>): React.JSX.Element | null {
	const focused = table.getFocusedCell();
	return focused === undefined ? null : <CellEditorSheet table={table} cell={focused} onChange={onChange} labels={labels} visible={visible} onClose={onClose} />;
}

type FocusedCell<TData extends RowData> = NonNullable<ReturnType<DataGridTableInstance<TData>["getFocusedCell"]>>;

/** The editor sheet: a field holding the cell's text, Cancel and Save. */
function CellEditorSheet<TData extends RowData>({
	table,
	cell,
	onChange,
	labels,
	visible,
	onClose,
}: CellEditorProps<TData> & { readonly cell: FocusedCell<TData> }): React.JSX.Element {
	// Mounted afresh for each opening (its key), so it starts from the cell's current text.
	const [text, setText] = React.useState(dataGridCellText(cell.column, cell.row));
	const save = React.useCallback((): void => {
		const columnIndex = dataGridDisplayColumns(table).findIndex((column): boolean => column.id === cell.column.id);
		const rowIndex = table.getRowsInDisplayOrder().findIndex((row): boolean => row.id === cell.row.id);
		onChange(dataGridCellsChange(table, { minRowIndex: rowIndex, maxRowIndex: rowIndex, minColumnIndex: columnIndex, maxColumnIndex: columnIndex }, [[text]], "edit"));
		onClose();
	}, [cell, onChange, onClose, table, text]);
	const title = dataGridColumnLabel(cell.column);
	return (
		<BottomSheet visible={visible} title={title} onClose={onClose}>
			<View className="gap-3">
				<Input
					value={text}
					onChange={setText}
					accessibilityLabel={title}
					keyboardType={cell.column.columnDef.meta?.cellEdit?.control === "number" ? "decimal-pad" : "default"}
					autoFocus
				/>
				<View className="flex-row justify-end gap-2">
					<Button label={labels.cancel} variant="ghost" size="sm" onPress={onClose} />
					<Button label={labels.save} size="sm" onPress={save} />
				</View>
			</View>
		</BottomSheet>
	);
}
