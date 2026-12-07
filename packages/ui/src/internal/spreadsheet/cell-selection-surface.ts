// The cell selection's shared surface: one grid body viewport and the actions every input path needs — focusing,
// scrolling, jumping, opening the editor, writing a cut (plan F-09: split from the 719-line
// `attachTableEngineCellSelection` closure in cell-selection.tsx).
//
// **Design:** a class (Encapsulation) holding what the closure shared as captured variables: the viewport, its focus
// target, the pending focus retry. The keyboard, clipboard and pointer handlers each receive this surface and call its
// methods (composition, Dependency Inversion: they depend on the surface, not on one another). It reads the latest
// table and props through getters at event time, so a React re-render never rebuilds it.

import { itemAt, LIST_SLOT_INDEX } from "@workspace/shared";
import type { RowData } from "@tanstack/react-table";

import type {
	TableEngineCellAddress,
	TableEngineCellEditRequest,
	TableEngineCellsChangeDetails,
	TableEngineCoreTable,
	TableEngineLayoutProps,
	TableEngineTypedGrid,
} from "../table-engine/table-engine";
import { getTableEngineDisplayOrderedColumns, getTableEngineWritableCellEdit, isSelectableColumn } from "./cell-selection-clipboard";
import {
	buildTableEngineClearDetails,
	buildTableEngineEditorSession,
	findTableEngineCellElement,
	findTableEngineFocusTarget,
	findTableEngineScroller,
	FOCUS_RETRY_ATTEMPTS,
	FOCUS_RETRY_DELAY_MS,
	FOCUSED_CELL_SELECTOR,
	getTableEngineActiveCorner,
	getTableEngineRenderedRowIds,
	getTableEngineStepTarget,
	HALF,
	onNextTableEngineFrame,
	pointTableEngineActiveDescendant,
	resolveTableEngineJumpRowIndex,
	retryTableEngineAttempt,
	scrollTableEngineCellIntoView,
	type TableEngineEditorSession,
	type TableEngineFocusCellOptions,
	type TableEngineJumpColumnTarget,
	type TableEngineJumpRowTarget,
	type TableEngineStepDirection,
} from "./cell-selection-model";

/** Where a jump's target row sits among all rows, for scrolling a virtualized grid to a row it has not mounted. */
export interface TableEngineScrollJump {
	readonly rowIndex: number;
	readonly rowCount: number;
}

/** What the surface reads and calls back into. */
export interface TableEngineSelectionSurfaceOptions<TData extends RowData> {
	readonly viewport: HTMLElement;
	/** Latest typed grid (table + write callbacks), read at event time. */
	readonly getGrid: () => TableEngineTypedGrid<TData>;
	/** Latest TData-free grid props, read at event time. */
	readonly getProps: () => TableEngineLayoutProps;
	readonly openEditor: (session: TableEngineEditorSession) => void;
}

/**
 * One visual-space step of the focused cell (the order the viewport draws), the feature's own move as the fallback
 * where the viewport cannot place it (a row on another page); at an edge the focus stays put.
 *
 * **Where to use:** arrow keys, Enter, Tab, and an editor's Enter/Tab advance.
 */
export function moveTableEngineFocusVisual<TData extends RowData>(table: TableEngineCoreTable<TData>, viewport: HTMLElement, direction: TableEngineStepDirection): void {
	const focused = table.getFocusedCell();
	const target = focused === undefined ? null : getTableEngineStepTarget(table, viewport, { rowId: focused.row.id, columnId: focused.column.id }, direction);
	if (target === "edge") {
		return;
	}
	if (target !== null) {
		table.setFocusedCell(target.rowId, target.columnId);
		return;
	}
	table.moveCellSelection(direction);
}

/** The selectors of a focused cell's own controls, in the order generic activation tries them. */
const ACTIVATION_CANDIDATES: readonly string[] = ['[role="combobox"]', "select", "input, textarea", 'button, a, [role="checkbox"], [tabindex]:not([tabindex="-1"])'];

/**
 * One grid body viewport and the selection actions on it.
 *
 * **How to use:** `const surface = new TableEngineSelectionSurface({ viewport, getGrid, getProps, openEditor });`
 * then hand it to the keyboard, clipboard and pointer handlers; `dispose()` on teardown.
 * **Where to use:** `attachTableEngineCellSelection` only.
 */
export class TableEngineSelectionSurface<TData extends RowData> {
	public readonly viewport: HTMLElement;
	/** The focusable element of the container-focus model: the table carries role="grid", so DOM focus and aria-activedescendant live on it. */
	public readonly focusTarget: HTMLElement;
	public readonly ownerDocument: Document;
	private readonly _getGrid: () => TableEngineTypedGrid<TData>;
	private readonly _getProps: () => TableEngineLayoutProps;
	private readonly _openEditor: (session: TableEngineEditorSession) => void;
	private _focusRetryTimer: ReturnType<typeof setTimeout> | undefined = undefined;

	public constructor(options: TableEngineSelectionSurfaceOptions<TData>) {
		this.viewport = options.viewport;
		this.focusTarget = findTableEngineFocusTarget(options.viewport);
		this.ownerDocument = options.viewport.ownerDocument;
		this._getGrid = options.getGrid;
		this._getProps = options.getProps;
		this._openEditor = options.openEditor;
	}

	/** The latest table. */
	public table(): TableEngineCoreTable<TData> {
		return this._getGrid().table;
	}

	/** The latest grid props. */
	public props(): TableEngineLayoutProps {
		return this._getProps();
	}

	/** The latest write callback, if the consumer wired one. */
	public onCellsChange(): ((details: TableEngineCellsChangeDetails<TData>) => void) | undefined {
		return this._getGrid().onCellsChange;
	}

	/** Whether a range (not only one cell) can be selected. */
	public isRangeSelectionEnabled(): boolean {
		return this._getProps().tableLayout.cellSelectionMode !== "single";
	}

	/** Points `aria-activedescendant` at the focused cell. */
	public readonly syncActiveDescendant = (): void => {
		pointTableEngineActiveDescendant(this.focusTarget, this.viewport.querySelector(FOCUSED_CELL_SELECTOR));
	};

	/** Runs `callback` on the next frame (after React has committed the latest atom write). */
	public nextFrame(callback: () => void): void {
		onNextTableEngineFrame(this.viewport.ownerDocument.defaultView, this.viewport, callback);
	}

	/** Hands DOM focus back to the grid, on whatever cell was focused last. */
	public refocusGrid(): void {
		this.focusTarget.focus();
		this.syncActiveDescendant();
	}

	/**
	 * Scrolls the focused cell (or `explicitCell`) into view a frame later. `jump` places a jump's target row among all
	 * rows: in a virtualized grid that row may not be mounted, so the scroll is estimated first, then made precise.
	 */
	public scrollFocusedIntoView(jump?: TableEngineScrollJump, explicitCell?: TableEngineCellAddress): void {
		const { viewport } = this;
		const queryScrollCell = (): Element | null =>
			explicitCell === undefined ? viewport.querySelector(FOCUSED_CELL_SELECTOR) : findTableEngineCellElement(viewport, explicitCell.rowId, explicitCell.columnId);
		this.nextFrame((): void => {
			const cell = queryScrollCell();
			this.syncActiveDescendant();
			if (cell !== null || jump === undefined) {
				scrollTableEngineCellIntoView(cell);
				return;
			}
			// The spacer rows keep scrollHeight proportional to the row count, so estimate the offset, let the virtualizer
			// mount the region, then finish precisely.
			const scroller = findTableEngineScroller(viewport);
			if (scroller === null) {
				return;
			}
			scroller.scrollTop = ((jump.rowIndex + HALF) / jump.rowCount) * scroller.scrollHeight - scroller.clientHeight * HALF;
			this.nextFrame((): void => {
				scrollTableEngineCellIntoView(queryScrollCell());
				this.syncActiveDescendant();
			});
		});
	}

	/**
	 * Opens an editor for the focused writable cell: the grid's own overlay for a column with a built-in `control`, the
	 * consumer's through `onCellEditRequest` otherwise, and as a last resort (deliberate gestures only: Enter, F2,
	 * double-click) the cell's own interactive content. `false` when nothing can open.
	 */
	public requestCellEdit(initialText?: string): boolean {
		const cell = this.table().getFocusedCell();
		if (cell === undefined) {
			return false;
		}
		const cellEdit = getTableEngineWritableCellEdit(cell.column, cell.row.original);
		if (cellEdit !== null) {
			const session = buildTableEngineEditorSession(cell, cellEdit, initialText);
			if (session !== null) {
				this._openEditor(session);
				return true;
			}
			const { onCellEditRequest } = this._getGrid();
			if (onCellEditRequest !== undefined) {
				const request: TableEngineCellEditRequest<TData> = { rowId: cell.row.id, columnId: cell.column.id, row: cell.row.original, previousValue: cell.getValue() };
				onCellEditRequest(initialText === undefined ? request : { ...request, initialText });
				return true;
			}
		}
		return initialText === undefined && this.activateCellControl();
	}

	/** Focuses and clicks the focused cell's primary control, in priority order. */
	private activateCellControl(): boolean {
		const focusedCell = this.viewport.querySelector(FOCUSED_CELL_SELECTOR);
		if (focusedCell === null) {
			return false;
		}
		for (const candidate of ACTIVATION_CANDIDATES) {
			const control = focusedCell.querySelector<HTMLElement>(candidate);
			if (control !== null) {
				control.focus();
				control.click();
				return true;
			}
		}
		return false;
	}

	/**
	 * Focuses a cell once it is mounted (one bounded timer retry settles a freshly created row; timers, unlike frames,
	 * run in background tabs), then opens its editor when asked.
	 */
	public focusCell(rowId: string, columnId: string, options?: TableEngineFocusCellOptions): void {
		clearTimeout(this._focusRetryTimer);
		// Each attempt reports whether it is done: a grid that left the page has nothing left to do.
		this.retry((): boolean => {
			if (!this.viewport.isConnected) {
				return true;
			}
			const cell = findTableEngineCellElement(this.viewport, rowId, columnId);
			if (cell === null) {
				return false;
			}
			this.table().setFocusedCell(rowId, columnId);
			this.focusTarget.focus();
			pointTableEngineActiveDescendant(this.focusTarget, cell);
			scrollTableEngineCellIntoView(cell);
			if (options?.edit === true) {
				this.editOnceFocused(cell);
			}
			return true;
		});
	}

	/** Opens the editor once React has marked `cell` focused; a cell that left the page opens nothing. */
	private editOnceFocused(cell: Element): void {
		this.retry((): boolean => {
			if (!cell.isConnected) {
				return true;
			}
			if (!cell.hasAttribute("data-cell-focused")) {
				return false;
			}
			this.requestCellEdit();
			return true;
		});
	}

	private retry(attempt: () => boolean): void {
		retryTableEngineAttempt(attempt, FOCUS_RETRY_ATTEMPTS, FOCUS_RETRY_DELAY_MS, (timer: ReturnType<typeof setTimeout>): void => {
			this._focusRetryTimer = timer;
		});
	}

	/** Clears the selection and re-points the active descendant. */
	public clearSelection(): void {
		this.table().resetCellSelection(true);
		this.nextFrame(this.syncActiveDescendant);
	}

	/**
	 * Jumps the focus (Home, End, Ctrl+Arrows, PageUp/PageDown) in display-index space: plain jumps collapse to the
	 * target, Shift jumps keep the active range's opposite corner as the anchor. `false` without a focused cell.
	 */
	public jumpFocus(rowTarget: TableEngineJumpRowTarget, columnTarget: TableEngineJumpColumnTarget, extend: boolean): boolean {
		const table = this.table();
		const focused = table.getFocusedCell();
		if (focused === undefined) {
			return false;
		}
		const rows = table.getRowsInDisplayOrder();
		const selectable = getTableEngineDisplayOrderedColumns(table).filter((column) => isSelectableColumn(column));
		const rowIndex = focused.row.getDisplayIndex();
		const clampedRowIndex = this.renderedRowIndex(resolveTableEngineJumpRowIndex(rowTarget, rowIndex, rows.length), rowIndex);
		// A focused cell sits in a row and a selectable column, so neither list is empty here: the clamped
		// target is always there, and the focused cell itself stands in (no move) were it not.
		const targetRow = itemAt(rows, clampedRowIndex, focused.row);
		const targetColumn =
			columnTarget === "first" ? itemAt(selectable, LIST_SLOT_INDEX.first, focused.column) : columnTarget === "last" ? itemAt(selectable, -1, focused.column) : focused.column;
		if (extend) {
			const corner = getTableEngineActiveCorner(table);
			table.selectCellRange(
				{ anchorRowId: corner?.rowId ?? focused.row.id, anchorColumnId: corner?.columnId ?? focused.column.id, focusRowId: targetRow.id, focusColumnId: targetColumn.id },
				{ mode: "replace" },
			);
		} else {
			table.setFocusedCell(targetRow.id, targetColumn.id);
		}
		this.scrollFocusedIntoView({ rowIndex: clampedRowIndex, rowCount: rows.length }, extend ? { rowId: targetRow.id, columnId: targetColumn.id } : undefined);
		return true;
	}

	/** Walks a jump target back toward the focus until it lands on a rendered row, so a jump never focuses an off-page row. */
	private renderedRowIndex(targetIndex: number, focusIndex: number): number {
		const table = this.table();
		const rendered = getTableEngineRenderedRowIds(table, this.viewport);
		if (rendered === null) {
			return targetIndex;
		}
		const rows = table.getRowsInDisplayOrder();
		const step = targetIndex >= focusIndex ? -1 : 1;
		let index = targetIndex;
		let candidate = rows.at(index);
		while (index !== focusIndex && candidate !== undefined && !rendered.has(candidate.id)) {
			index += step;
			candidate = rows.at(index);
		}
		return index;
	}

	/** One visual-space step of the focused cell (`moveTableEngineFocusVisual`). */
	public moveFocusVisual(direction: TableEngineStepDirection): void {
		moveTableEngineFocusVisual(this.table(), this.viewport, direction);
	}

	/** Reports a clear of the selection (`source` "cut" or "clear") as one `onCellsChange` batch. `false` when no callback is wired. */
	public dispatchClear(source: "cut" | "clear", requireCopy: boolean): boolean {
		const onCellsChange = this.onCellsChange();
		if (onCellsChange === undefined) {
			return false;
		}
		const details = buildTableEngineClearDetails(this.table(), source, requireCopy, this.viewport);
		if (details !== null) {
			onCellsChange(details);
		}
		return true;
	}

	/** Drops a pending focus retry. */
	public dispose(): void {
		clearTimeout(this._focusRetryTimer);
	}
}
