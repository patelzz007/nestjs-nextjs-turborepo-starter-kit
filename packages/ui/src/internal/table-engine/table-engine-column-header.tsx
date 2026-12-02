"use client";

// The column header a column def renders (`header: ({ column }) =>
// <TableEngineColumnHeader column={column} title="Email" />`): a plain label, a
// sort button, or — once the grid enables pinning, moving or visibility — a
// menu with sort, pin, move and column-visibility sections. The `aria-sort`
// state itself lives on the `<th>` (TableEngineTable); this part only names and
// drives it.

import { mapValue } from "@workspace/shared";
import { Button } from "@workspace/ui/components/button";
import { TableEngineColumnVisibilityItem } from "./table-engine-column-visibility";
import {
	getColumnHeaderLabel,
	getTableEngineHeaderSpans,
	useTableEngine,
	useTableEngineAtom,
	type TableEngineCoreTable,
	type TableEngineFeatures,
	type TableEngineLook,
} from "./table-engine";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuSub,
	DropdownMenuSubContent,
	DropdownMenuSubTrigger,
	DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu";
import { cn } from "@workspace/ui/lib/core/utils";
import type { CellData, Column, RowData } from "@tanstack/react-table";
import { cva } from "class-variance-authority";
import {
	ArrowDownIcon,
	ArrowLeftIcon,
	ArrowLeftToLineIcon,
	ArrowRightIcon,
	ArrowRightToLineIcon,
	ArrowUpIcon,
	CheckIcon,
	ChevronsUpDownIcon,
	PinOffIcon,
	Settings2Icon,
} from "lucide-react";
import * as React from "react";

/** A header title's type per look: the grid's quiet body text, or the records look's small uppercase titles. */
const HEADER_TEXT_CLASS_NAMES: Readonly<Record<TableEngineLook, string>> = {
	grid: "text-sm font-normal text-secondary-foreground/80",
	records: "text-xs font-semibold tracking-wider text-muted-foreground uppercase",
};

export const tableEngineColumnHeaderVariants = cva("flex h-full items-center", {
	variants: {
		variant: {
			/** Not sortable, no menu: static text. */
			label: "gap-1.5 [&_svg]:size-3.5 [&_svg]:opacity-60",
			/** A sort button or a menu trigger. */
			control: "-ms-2 justify-between gap-1.5",
		},
		look: { grid: "", records: "" },
	},
	compoundVariants: [
		{ variant: "label", look: "grid", className: HEADER_TEXT_CLASS_NAMES.grid },
		{ variant: "label", look: "records", className: HEADER_TEXT_CLASS_NAMES.records },
	],
	defaultVariants: { variant: "label", look: "grid" },
});

/** The sort button or menu trigger, in the look's title type. */
const HEADER_BUTTON_CLASS_NAMES: Readonly<Record<TableEngineLook, string>> = {
	grid: cn("h-6 rounded-md px-2 hover:bg-secondary hover:text-foreground aria-expanded:bg-secondary aria-expanded:text-foreground", HEADER_TEXT_CLASS_NAMES.grid),
	records: cn("h-6 rounded-md px-2 hover:bg-secondary hover:text-foreground aria-expanded:bg-secondary aria-expanded:text-foreground", HEADER_TEXT_CLASS_NAMES.records),
};

/** The sort arrow's colour per look: the records look marks a sorted column in the primary colour. */
const SORTED_ICON_CLASS_NAMES: Readonly<Record<TableEngineLook, string>> = { grid: "", records: "text-primary" };

export interface TableEngineColumnHeaderProps<TData extends RowData, TValue extends CellData> extends Omit<React.ComponentProps<"div">, "title" | "ref"> {
	/** The TanStack Column instance. */
	readonly column: Column<TableEngineFeatures, TData, TValue>;
	/** Defaults to `meta.headerTitle`, then a string `columnDef.header`, then `column.id`. */
	readonly title?: string;
	/** Optional icon to display next to the title. */
	readonly icon?: React.ReactNode;
	/** Rendered as the menu's first section (e.g. a `TableEngineColumnFilter`). */
	readonly filter?: React.ReactNode;
	/** Adds the column-visibility submenu (with `tableLayout.columnsVisibility`). */
	readonly visibility?: boolean;
	/** Ref to the header's root element (React 19 ref prop — a generic `forwardRef` would erase `TData`). */
	readonly ref?: React.Ref<HTMLDivElement>;
}

/** What a move would do: the leaves that move together and the rendered neighbours on each side. */
export interface TableEngineColumnMoveTargets {
	readonly moving: readonly string[];
	readonly before: readonly string[] | undefined;
	readonly after: readonly string[] | undefined;
}

/**
 * Move neighbours come from what is RENDERED: the column's own pin family,
 * visible leaves only, so a click never trades places with a hidden or pinned
 * column. A peer is a sibling at the column's header level together with its
 * leaves and the leaves its `meta.headerColSpan` covers, so groups and spans
 * move as one; a group column itself does not move.
 */
export function getTableEngineColumnMoveTargets<TData extends RowData, TValue extends CellData>(
	column: Column<TableEngineFeatures, TData, TValue>,
): TableEngineColumnMoveTargets {
	const { table } = column;
	const isPinned = column.getIsPinned();
	const familyLeaves = isPinned === "start" ? table.getStartVisibleLeafColumns() : isPinned === "end" ? table.getEndVisibleLeafColumns() : table.getCenterVisibleLeafColumns();
	const renderedOrder = new Map(familyLeaves.map((leafColumn, index) => [leafColumn.id, index]));
	// Only ever handed ids `renderedOrder` holds (the peers are filtered to them first).
	const byRenderedOrder = (left: string, right: string): number => mapValue(renderedOrder, left, 0) - mapValue(renderedOrder, right, 0);
	const headerSpans = getTableEngineHeaderSpans(table);
	const coveredIds = new Set([...headerSpans.values()].flat().map((leafColumn) => leafColumn.id));
	const siblings = column.parent?.columns ?? table.getAllColumns();
	const peers = siblings
		.filter((sibling) => !coveredIds.has(sibling.id))
		.map((sibling) =>
			[...sibling.getLeafColumns(), ...(headerSpans.get(sibling.id) ?? [])]
				.map((leafColumn) => leafColumn.id)
				.filter((id) => renderedOrder.has(id))
				.sort(byRenderedOrder),
		)
		.filter((leaves) => leaves.length > 0)
		.sort(([leftFirst = ""], [rightFirst = ""]) => byRenderedOrder(leftFirst, rightFirst));
	const index = column.columns.length > 0 ? -1 : peers.findIndex(([first]) => first === column.id);
	// Not `peers.at(index)` alone: at -1 it wraps to the LAST peer, and a group (or a leaf a span covers) would name another column.
	const own = index === -1 ? undefined : peers.at(index);
	return {
		moving: own ?? [column.id],
		before: index > 0 ? peers.at(index - 1) : undefined,
		after: index !== -1 && index < peers.length - 1 ? peers.at(index + 1) : undefined,
	};
}

/**
 * The column order after re-seating `moving` before / after `neighbour`. The
 * base is the consumer's `columnOrder` completed with every leaf it leaves out
 * (in definition order — the completion TanStack applies when rendering), so
 * every other column keeps its place.
 */
export function moveTableEngineColumns(
	columnOrder: readonly string[],
	definitionOrder: readonly string[],
	moving: readonly string[],
	neighbour: readonly string[],
	side: "before" | "after",
): string[] | null {
	const fullOrder = [...columnOrder, ...definitionOrder.filter((id) => !columnOrder.includes(id))];
	const remaining = fullOrder.filter((id) => !moving.includes(id));
	const anchor = side === "before" ? neighbour.at(0) : neighbour.at(-1);
	const at = anchor === undefined ? -1 : remaining.indexOf(anchor);
	if (at === -1) {
		return null;
	}
	const insertAt = side === "before" ? at : at + 1;
	return [...remaining.slice(0, insertAt), ...moving, ...remaining.slice(insertAt)];
}

/**
 * Re-seats `moving` beside `neighbour` in the table's column order. No neighbour (the column is already at that end),
 * or one the order does not hold, moves nothing.
 */
export function applyTableEngineColumnMove<TData extends RowData>(
	table: TableEngineCoreTable<TData>,
	order: { readonly columnOrder: readonly string[]; readonly definitionOrder: readonly string[] },
	moving: readonly string[],
	neighbour: readonly string[] | undefined,
	side: "before" | "after",
): void {
	if (neighbour === undefined) {
		return;
	}
	const next = moveTableEngineColumns(order.columnOrder, order.definitionOrder, moving, neighbour, side);
	if (next !== null) {
		table.setColumnOrder(next);
	}
}

// Unpinning moves a column into another header list, which remounts its
// header, so the focus request outlives the button: the next header rendered
// for that column takes it. `column` keeps its identity across renders.
const pendingUnpinFocus = new WeakSet();

interface MenuCheckProps {
	readonly checked: boolean;
}

function MenuCheck({ checked }: MenuCheckProps): React.JSX.Element | null {
	return checked ? <CheckIcon aria-hidden="true" className="size-4 text-primary" /> : null;
}

function SortIcon({ sorted, look }: { readonly sorted: false | "asc" | "desc"; readonly look: TableEngineLook }): React.JSX.Element {
	if (sorted === "desc") {
		return <ArrowDownIcon aria-hidden="true" className={cn("size-3.5", SORTED_ICON_CLASS_NAMES[look])} />;
	}
	if (sorted === "asc") {
		return <ArrowUpIcon aria-hidden="true" className={cn("size-3.5", SORTED_ICON_CLASS_NAMES[look])} />;
	}
	return <ChevronsUpDownIcon aria-hidden="true" className="mt-px size-3.5" />;
}

/** A column header: label, sort button, or a sort/pin/move/visibility menu, per the grid's layout flags. */
export function TableEngineColumnHeader<TData extends RowData, TValue extends CellData>({
	column,
	title,
	icon,
	className,
	filter,
	visibility = false,
	ref,
	...props
}: TableEngineColumnHeaderProps<TData, TValue>): React.JSX.Element {
	const { labels, isLoading, props: gridProps } = useTableEngine();
	const { tableLayout } = gridProps;
	const { table } = column;
	// Sort/pin/order/visibility reach this header through builder calls on a
	// column that keeps its identity; subscribing makes them real dependencies.
	useTableEngineAtom(table.atoms.sorting);
	useTableEngineAtom(table.atoms.columnPinning);
	useTableEngineAtom(table.atoms.columnVisibility);
	const columnOrder = useTableEngineAtom(table.atoms.columnOrder);

	const resolvedTitle = title ?? getColumnHeaderLabel(column);
	const isSorted = column.getIsSorted();
	const isPinned = column.getIsPinned();
	const canSort = column.getCanSort();
	const canPin = column.getCanPin();
	const canResize = column.getCanResize();
	const menuTriggerRef = React.useRef<HTMLButtonElement | null>(null);
	React.useLayoutEffect((): void => {
		if (pendingUnpinFocus.delete(column)) {
			menuTriggerRef.current?.focus();
		}
	});

	const moveTargets = getTableEngineColumnMoveTargets(column);
	const definitionOrder = table
		.getAllColumns()
		.flatMap((topColumn) => topColumn.getLeafColumns())
		.map((leafColumn) => leafColumn.id);

	const moveBeside = React.useCallback(
		(neighbour: readonly string[] | undefined, side: "before" | "after"): void => {
			applyTableEngineColumnMove(table, { columnOrder, definitionOrder }, moveTargets.moving, neighbour, side);
		},
		[columnOrder, definitionOrder, moveTargets.moving, table],
	);

	// column.toggleSorting has no getCanSort() guard of its own.
	const handleSort = React.useCallback((): void => {
		if (!canSort) {
			return;
		}
		if (isSorted === "asc") {
			column.toggleSorting(true);
		} else if (isSorted === "desc" && tableLayout.sortCycle === "asc-desc-none") {
			column.clearSorting();
		} else {
			column.toggleSorting(false);
		}
	}, [canSort, column, isSorted, tableLayout.sortCycle]);
	const handleSortAscending = React.useCallback((): void => {
		if (isSorted === "asc") {
			column.clearSorting();
		} else {
			column.toggleSorting(false);
		}
	}, [column, isSorted]);
	const handleSortDescending = React.useCallback((): void => {
		if (isSorted === "desc") {
			column.clearSorting();
		} else {
			column.toggleSorting(true);
		}
	}, [column, isSorted]);
	const handlePinStart = React.useCallback((): void => {
		column.pin(isPinned === "start" ? false : "start");
	}, [column, isPinned]);
	const handlePinEnd = React.useCallback((): void => {
		column.pin(isPinned === "end" ? false : "end");
	}, [column, isPinned]);
	const handleMoveStart = React.useCallback((): void => {
		moveBeside(moveTargets.before, "before");
	}, [moveBeside, moveTargets.before]);
	const handleMoveEnd = React.useCallback((): void => {
		moveBeside(moveTargets.after, "after");
	}, [moveBeside, moveTargets.after]);
	const handleUnpin = React.useCallback(
		(event: React.MouseEvent<HTMLButtonElement>): void => {
			const scrollArea = event.currentTarget.closest<HTMLElement>('[data-slot="scroll-area-viewport"]');
			pendingUnpinFocus.add(column);
			column.pin(false);
			// A column the virtual window leaves unmounted claims nothing, so the
			// grid's scroll area takes focus instead of the page.
			requestAnimationFrame((): void => {
				if (pendingUnpinFocus.delete(column)) {
					scrollArea?.focus();
				}
			});
		},
		[column],
	);

	const showPin = tableLayout.columnsPinnable && canPin;
	const showVisibility = tableLayout.columnsVisibility && visibility;
	const hasControls = tableLayout.columnsMovable || showVisibility || showPin || filter !== undefined;
	// A start-pinned column's resize handle covers the end of its cell, so the
	// unpin button steps in to clear it — unless nothing follows its group.
	const unpinClearsResizeHandle =
		tableLayout.columnsResizable &&
		canResize &&
		isPinned === "start" &&
		!(column.getIsLastColumn("start") && table.getCenterVisibleLeafColumns().length === 0 && table.getEndVisibleLeafColumns().length === 0);

	const buttonContent = (
		<>
			{icon}
			{resolvedTitle}
			{canSort ? <SortIcon sorted={isSorted} look={tableLayout.look} /> : null}
		</>
	);

	if (hasControls) {
		const sections: React.ReactNode[] = [];
		if (filter !== undefined) {
			sections.push(
				<DropdownMenuGroup key="filter">
					<DropdownMenuLabel>{filter}</DropdownMenuLabel>
				</DropdownMenuGroup>,
			);
		}
		if (canSort) {
			sections.push(
				<DropdownMenuGroup key="sort">
					<DropdownMenuItem onClick={handleSortAscending}>
						<ArrowUpIcon aria-hidden="true" className="size-3.5" />
						<span className="grow">{labels.sortAscending}</span>
						<MenuCheck checked={isSorted === "asc"} />
					</DropdownMenuItem>
					<DropdownMenuItem onClick={handleSortDescending}>
						<ArrowDownIcon aria-hidden="true" className="size-3.5" />
						<span className="grow">{labels.sortDescending}</span>
						<MenuCheck checked={isSorted === "desc"} />
					</DropdownMenuItem>
				</DropdownMenuGroup>,
			);
		}
		if (showPin) {
			sections.push(
				<DropdownMenuGroup key="pin">
					<DropdownMenuItem onClick={handlePinStart}>
						<ArrowLeftToLineIcon aria-hidden="true" className="size-3.5" />
						<span className="grow">{labels.pinColumnStart}</span>
						<MenuCheck checked={isPinned === "start"} />
					</DropdownMenuItem>
					<DropdownMenuItem onClick={handlePinEnd}>
						<ArrowRightToLineIcon aria-hidden="true" className="size-3.5" />
						<span className="grow">{labels.pinColumnEnd}</span>
						<MenuCheck checked={isPinned === "end"} />
					</DropdownMenuItem>
				</DropdownMenuGroup>,
			);
		}
		if (tableLayout.columnsMovable) {
			sections.push(
				<DropdownMenuGroup key="move">
					<DropdownMenuItem onClick={handleMoveStart} disabled={moveTargets.before === undefined || isPinned !== false}>
						<ArrowLeftIcon aria-hidden="true" className="size-3.5" />
						<span>{labels.moveColumnStart}</span>
					</DropdownMenuItem>
					<DropdownMenuItem onClick={handleMoveEnd} disabled={moveTargets.after === undefined || isPinned !== false}>
						<ArrowRightIcon aria-hidden="true" className="size-3.5" />
						<span>{labels.moveColumnEnd}</span>
					</DropdownMenuItem>
				</DropdownMenuGroup>,
			);
		}
		if (showVisibility) {
			sections.push(
				<DropdownMenuSub key="visibility">
					<DropdownMenuSubTrigger>
						<Settings2Icon aria-hidden="true" className="size-3.5" />
						<span>{labels.columnsMenu}</span>
					</DropdownMenuSubTrigger>
					<DropdownMenuSubContent>
						{table
							.getAllColumns()
							.filter((candidate) => candidate.getCanHide())
							.map((candidate) => (
								<TableEngineColumnVisibilityItem key={candidate.id} column={candidate} />
							))}
					</DropdownMenuSubContent>
				</DropdownMenuSub>,
			);
		}

		return (
			<div
				ref={ref}
				data-slot="table-engine-column-header"
				className={cn(tableEngineColumnHeaderVariants({ variant: "control", look: tableLayout.look }), className)}
				{...props}>
				<DropdownMenu>
					<DropdownMenuTrigger
						ref={menuTriggerRef}
						render={
							<Button variant="ghost" size="sm" className={HEADER_BUTTON_CLASS_NAMES[tableLayout.look]} disabled={isLoading}>
								{buttonContent}
							</Button>
						}
					/>
					<DropdownMenuContent className="w-44" align="start">
						{sections.map((section, index) => (
							<React.Fragment key={`section-${String(index)}`}>
								{index > 0 ? <DropdownMenuSeparator /> : null}
								{section}
							</React.Fragment>
						))}
					</DropdownMenuContent>
				</DropdownMenu>
				{showPin && isPinned !== false ? (
					<span className={cn("-me-1 flex min-w-7 shrink-[999]", unpinClearsResizeHandle ? "pe-4" : undefined)}>
						<Button
							size="icon-xs"
							variant="ghost"
							className="rounded-md"
							onClick={handleUnpin}
							aria-label={labels.unpinColumn(resolvedTitle)}
							title={labels.unpinColumn(resolvedTitle)}>
							<PinOffIcon aria-hidden="true" className="size-3.5 opacity-50" />
						</Button>
					</span>
				) : null}
			</div>
		);
	}

	if (canSort || (tableLayout.columnsResizable && canResize)) {
		return (
			<div
				ref={ref}
				data-slot="table-engine-column-header"
				className={cn(tableEngineColumnHeaderVariants({ variant: "control", look: tableLayout.look }), className)}
				{...props}>
				<Button variant="ghost" size="sm" className={HEADER_BUTTON_CLASS_NAMES[tableLayout.look]} disabled={isLoading} onClick={handleSort}>
					{buttonContent}
				</Button>
			</div>
		);
	}

	return (
		<div ref={ref} data-slot="table-engine-column-header" className={cn(tableEngineColumnHeaderVariants({ variant: "label", look: tableLayout.look }), className)} {...props}>
			{icon}
			{resolvedTitle}
		</div>
	);
}
