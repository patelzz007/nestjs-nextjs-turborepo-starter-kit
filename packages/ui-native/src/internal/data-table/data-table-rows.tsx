// The native data table's row parts: the sortable header cell, the in-place cell editor, the row's ⋯ actions, a body
// row, a card row, and the small buttons the chrome uses (plan F-10: split from components/data-table.tsx).
//
// **Design:** each part is a presentational component with one job (Single Responsibility); the table hands each its
// data and callbacks (Dependency Inversion through props), and rows are `React.memo`ised so a selection change
// redraws only the rows it touched. Parts compose kit primitives (Checkbox, DropdownMenu, Input) instead of
// re-implementing them (composition over inheritance).

import type { Column, RowData } from "@tanstack/react-table";
import { formatDataTableLabel, resolveDataTableRowActionTone, type DataTableRowActionTone } from "@workspace/ui-kit-logic";
import ArrowDownIcon from "lucide-react-native/icons/arrow-down";
import ArrowUpIcon from "lucide-react-native/icons/arrow-up";
import ArrowUpDownIcon from "lucide-react-native/icons/arrow-up-down";
import EllipsisIcon from "lucide-react-native/icons/ellipsis";
import GripVerticalIcon from "lucide-react-native/icons/grip-vertical";
import XIcon from "lucide-react-native/icons/x";
import * as React from "react";
import { Pressable, Text, View } from "react-native";
import { z } from "zod";

import { Button } from "../../components/button";
import { Checkbox } from "../../components/checkbox";
import { DropdownMenu, type DropdownMenuItemData } from "../../components/dropdown-menu";
import { Icon, type LucideIcon } from "../../components/icon";
import { Input } from "../../components/input";
import { SortableItemHandle } from "../../components/sortable";
import { cn } from "../../lib/cn";
import { nextDataTableSort, type DataTableSortCycle } from "../../lib/data-table";
import {
	cellValueOf,
	dataTableCellVariants,
	dataTableRowVariants,
	dataTableUtilityCellVariants,
	scalarText,
	type DataTableAction,
	type DataTableColumn,
	type DataTableColumnWidth,
	type DataTableFeatures,
	type DataTableRow,
	type NativeDataTableLabels,
	type RowHandler,
} from "./data-table-model";

interface HeaderCellProps {
	readonly column: Column<DataTableFeatures, RowData>;
	readonly header: string;
	readonly width: DataTableColumnWidth;
	readonly align: "start" | "end";
	readonly sortCycle: DataTableSortCycle;
	readonly labels: NativeDataTableLabels;
}

/**
 * A column's header: plain text, or a button that steps the column's sort through `sortCycle` and says how it is sorted.
 *
 * Use it once per visible column in a header row.
 */
export function HeaderCell({ column, header, width, align, sortCycle, labels }: HeaderCellProps): React.JSX.Element {
	const sorted = column.getIsSorted();
	const handlePress = React.useCallback((): void => {
		const next = nextDataTableSort(column.getIsSorted(), sortCycle);
		if (next === false) {
			column.clearSorting();
		} else {
			column.toggleSorting(next === "desc");
		}
	}, [column, sortCycle]);
	const title = (
		<Text numberOfLines={1} className="text-caption font-sans-medium text-muted-foreground">
			{header}
		</Text>
	);
	if (!column.getCanSort()) {
		return (
			<View accessible accessibilityRole="header" accessibilityLabel={header} className={dataTableCellVariants({ width, align })}>
				{title}
			</View>
		);
	}
	const sortIcon = sorted === "asc" ? ArrowUpIcon : sorted === "desc" ? ArrowDownIcon : ArrowUpDownIcon;
	const state = sorted === "asc" ? labels.sortedAscending : sorted === "desc" ? labels.sortedDescending : null;
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={state === null ? header : `${header}, ${state}`}
			accessibilityHint={labels.sortHint}
			onPress={handlePress}
			className={cn(dataTableCellVariants({ width, align }), "flex-row items-center justify-start gap-1 active:opacity-70")}>
			{title}
			<Icon icon={sortIcon} size="xs" colorClassName={sorted === false ? "accent-muted-foreground" : "accent-primary"} />
		</Pressable>
	);
}

interface CellEditorProps {
	readonly draft: string;
	readonly header: string;
	readonly onChange: (text: string) => void;
	readonly onCommit: (text: string) => void;
}

/** The open editor of one cell: it hands its draft over when the person is done (Return, or leaving the field). */
function CellEditor({ draft, header, onChange, onCommit }: CellEditorProps): React.JSX.Element {
	const commit = React.useCallback((): void => {
		onCommit(draft);
	}, [draft, onCommit]);
	return (
		<Input
			value={draft}
			onChange={onChange}
			onSubmitEditing={commit}
			onBlur={commit}
			autoFocus
			selectTextOnFocus
			accessibilityLabel={header}
			size="sm"
			returnKeyType="done"
			className="min-h-9 w-full"
		/>
	);
}

interface EditableCellProps {
	readonly row: DataTableRow;
	readonly columnId: string;
	readonly header: string;
	readonly children: React.ReactNode;
	readonly onCommit: (row: DataTableRow, columnId: string, text: string) => void;
	readonly labels: NativeDataTableLabels;
}

/**
 * A cell that edits in place: a press swaps the drawing for an editor holding the value's text, and done commits it.
 *
 * Use it around a cell's drawing when the table is `editable` and the column is one of the editable ones.
 */
export function EditableCell({ row, columnId, header, children, onCommit, labels }: EditableCellProps): React.JSX.Element {
	const [draft, setDraft] = React.useState<string | null>(null);
	const open = React.useCallback((): void => {
		setDraft(scalarText(cellValueOf(row, columnId)));
	}, [columnId, row]);
	const commit = React.useCallback(
		(text: string): void => {
			onCommit(row, columnId, text);
			setDraft(null);
		},
		[columnId, onCommit, row],
	);
	if (draft !== null) {
		return <CellEditor draft={draft} header={header} onChange={setDraft} onCommit={commit} />;
	}
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={scalarText(cellValueOf(row, columnId))}
			accessibilityHint={formatDataTableLabel(labels.editCell, { column: header })}
			onPress={open}
			className="w-full active:opacity-70">
			{children}
		</Pressable>
	);
}

/** Each tone's icon tile: the hue as the glyph's colour on its own soft fill. */
const ROW_ACTION_TONE_TILE: Readonly<Record<DataTableRowActionTone, { readonly fill: string; readonly glyph: string }>> = {
	blue: { fill: "bg-tone-blue-soft", glyph: "accent-tone-blue" },
	violet: { fill: "bg-tone-violet-soft", glyph: "accent-tone-violet" },
	teal: { fill: "bg-tone-teal-soft", glyph: "accent-tone-teal" },
	green: { fill: "bg-tone-green-soft", glyph: "accent-tone-green" },
	orange: { fill: "bg-tone-orange-soft", glyph: "accent-tone-orange" },
	yellow: { fill: "bg-tone-yellow-soft", glyph: "accent-tone-yellow" },
	destructive: { fill: "bg-destructive-soft", glyph: "accent-destructive" },
};

/** A row action's coloured icon tile, in front of its title in the ⋯ menu; decorative (the title names the action). */
function RowActionTile({ icon, tone }: { readonly icon: LucideIcon; readonly tone: DataTableRowActionTone }): React.JSX.Element {
	const { fill, glyph } = ROW_ACTION_TONE_TILE[tone];
	return (
		<View
			importantForAccessibility="no-hide-descendants"
			accessibilityElementsHidden
			className={cn("size-8 items-center justify-center rounded-full", fill)}
			testID={`row-action-tile-${tone}`}>
			<Icon icon={icon} size="sm" colorClassName={glyph} />
		</View>
	);
}

interface RowActionsProps {
	readonly row: DataTableRow;
	readonly actions: readonly DataTableAction<RowData>[];
	readonly rowName: string;
	readonly labels: NativeDataTableLabels;
}

/** A row's ⋯ menu: each action as a toned icon tile, a title and a subtitle; a pick runs it on the row. */
function RowActions({ row, actions, rowName, labels }: RowActionsProps): React.JSX.Element {
	const items = React.useMemo(
		(): DropdownMenuItemData<string>[] =>
			actions.map((action, position): DropdownMenuItemData<string> => {
				const tone = resolveDataTableRowActionTone(action.tone, position);
				return {
					value: action.key,
					label: action.label,
					description: action.description,
					leading: action.icon === undefined ? undefined : <RowActionTile icon={action.icon} tone={tone} />,
					variant: tone === "destructive" ? "destructive" : "default",
				};
			}),
		[actions],
	);
	const handleSelect = React.useCallback(
		(key: string): void => {
			actions.find((action): boolean => action.key === key)?.onPress(row.original);
		},
		[actions, row],
	);
	return (
		<DropdownMenu
			label={`${labels.openRowMenu}, ${rowName}`}
			title={labels.actionsMenuTitle}
			items={items}
			onSelect={handleSelect}
			icon={EllipsisIcon}
			variant="ghost"
			size="icon"
			hideChevron
		/>
	);
}

interface BodyCellProps {
	readonly row: DataTableRow;
	readonly columnId: string;
	readonly definition: DataTableColumn<RowData> | undefined;
	readonly editable: boolean;
	readonly onCellCommit: (row: DataTableRow, columnId: string, text: string) => void;
	readonly labels: NativeDataTableLabels;
}

/** One data cell: the column's drawing (or its value as text), wrapped in an editor when the column edits. */
function BodyCell({ row, columnId, definition, editable, onCellCommit, labels }: BodyCellProps): React.JSX.Element {
	const drawn = definition?.cell?.(row.original) ?? (
		<Text numberOfLines={1} className="text-label font-sans text-foreground">
			{scalarText(cellValueOf(row, columnId))}
		</Text>
	);
	return (
		<View className={dataTableCellVariants({ width: definition?.width ?? "md", align: definition?.align ?? "start" })}>
			{editable ? (
				// Only the caller's own columns edit, and each has a definition; the caught schema names the stand-in for a
				// header the lookup's type leaves possibly missing.
				<EditableCell row={row} columnId={columnId} header={z.string().catch(columnId).parse(definition?.header)} onCommit={onCellCommit} labels={labels}>
					{drawn}
				</EditableCell>
			) : (
				drawn
			)}
		</View>
	);
}

export interface BodyRowProps {
	readonly row: DataTableRow;
	readonly columns: readonly Column<DataTableFeatures, RowData>[];
	readonly definitions: ReadonlyMap<string, DataTableColumn<RowData>>;
	readonly selectable: boolean;
	readonly selected: boolean;
	readonly onToggleSelected: (row: DataTableRow, selected: boolean) => void;
	readonly actions: readonly DataTableAction<RowData>[];
	readonly rowName: string;
	readonly editableColumns: ReadonlySet<string> | null;
	readonly onCellCommit: (row: DataTableRow, columnId: string, text: string) => void;
	readonly onRowPress: RowHandler<RowData> | undefined;
	/** Draws the row's drag handle: only in the part of the row that sits in the `Sortable`. */
	readonly dragHandle: boolean;
	readonly showUtilities: boolean;
	readonly labels: NativeDataTableLabels;
}

/**
 * One row's cells (the pinned part or the scrolling part, `showUtilities` saying which holds the selection box and
 * the ⋯ menu). A pressable row (`onRowPress`) is a button on its utility part.
 */
export const BodyRow = React.memo(function BodyRow(props: BodyRowProps): React.JSX.Element {
	const { row, columns, definitions, selectable, selected, onToggleSelected, actions, rowName, editableColumns, onCellCommit, onRowPress, dragHandle, showUtilities, labels } =
		props;
	const handleSelected = React.useCallback(
		(checked: boolean): void => {
			onToggleSelected(row, checked);
		},
		[onToggleSelected, row],
	);
	const handlePress = React.useCallback((): void => {
		onRowPress?.(row.original);
	}, [onRowPress, row]);
	const cells = (
		<>
			{dragHandle ? (
				<View className={dataTableUtilityCellVariants()}>
					<SortableItemHandle>
						<Icon icon={GripVerticalIcon} size="sm" colorClassName="accent-muted-foreground" />
					</SortableItemHandle>
				</View>
			) : null}
			{showUtilities && selectable ? (
				<View className={dataTableUtilityCellVariants()}>
					<Checkbox label={formatDataTableLabel(labels.selectNamedRow, { row: rowName })} labelHidden checked={selected} onChange={handleSelected} size="sm" />
				</View>
			) : null}
			{columns.map((column): React.JSX.Element => (
				<BodyCell
					key={column.id}
					row={row}
					columnId={column.id}
					definition={definitions.get(column.id)}
					editable={editableColumns?.has(column.id) ?? false}
					onCellCommit={onCellCommit}
					labels={labels}
				/>
			))}
			{!showUtilities || actions.length === 0 ? null : (
				<View className={dataTableUtilityCellVariants()}>
					<RowActions row={row} actions={actions} rowName={rowName} labels={labels} />
				</View>
			)}
		</>
	);
	if (onRowPress !== undefined && showUtilities) {
		return (
			<Pressable accessibilityRole="button" accessibilityLabel={rowName} onPress={handlePress} className={dataTableRowVariants({ selected, pressable: true })}>
				{cells}
			</Pressable>
		);
	}
	return <View className={dataTableRowVariants({ selected })}>{cells}</View>;
});

interface CardRowProps {
	readonly row: DataTableRow;
	readonly selectable: boolean;
	readonly selected: boolean;
	readonly onToggleSelected: (row: DataTableRow, selected: boolean) => void;
	readonly rowName: string;
	readonly labels: NativeDataTableLabels;
	readonly children: React.ReactNode;
}

/** A card row: the caller's card, with a selection box before it when rows select. */
export function CardRow({ row, selectable, selected, onToggleSelected, rowName, labels, children }: CardRowProps): React.ReactNode {
	const handleSelected = React.useCallback(
		(checked: boolean): void => {
			onToggleSelected(row, checked);
		},
		[onToggleSelected, row],
	);
	if (!selectable) {
		return children;
	}
	return (
		<View className="flex-row items-start gap-2">
			<Checkbox label={formatDataTableLabel(labels.selectNamedRow, { row: rowName })} labelHidden checked={selected} onChange={handleSelected} size="sm" />
			<View className="flex-1">{children}</View>
		</View>
	);
}

interface BulkActionButtonProps {
	readonly actionKey: string;
	readonly label: string;
	readonly icon: LucideIcon | undefined;
	readonly destructive: boolean;
	readonly onRun: (key: string) => void;
}

/** A bulk action's button in the selection bar: runs the action by key. */
export const BulkActionButton = React.memo(function BulkActionButton({ actionKey, label, icon, destructive, onRun }: BulkActionButtonProps): React.JSX.Element {
	const handlePress = React.useCallback((): void => {
		onRun(actionKey);
	}, [actionKey, onRun]);
	return <Button label={label} icon={icon} variant={destructive ? "destructive" : "outline"} size="sm" onPress={handlePress} />;
});

/** The clear button's extra touch area around its 16 pt glyph, to reach 44 pt (rules/04). */
const CLEAR_HIT_SLOP = 14;

/** The search field's clear button: empties the search through `onClear("")`. */
export function ClearSearchButton({ label, onClear }: { readonly label: string; readonly onClear: (text: string) => void }): React.JSX.Element {
	const handlePress = React.useCallback((): void => {
		onClear("");
	}, [onClear]);
	return (
		<Pressable accessibilityRole="button" accessibilityLabel={label} onPress={handlePress} hitSlop={CLEAR_HIT_SLOP} className="active:opacity-60">
			<Icon icon={XIcon} size="sm" colorClassName="accent-muted-foreground" />
		</Pressable>
	);
}
