// The cell selection's pointer gestures: the two-step activation of in-cell controls, drag-to-select, the fill
// handle, click-to-edit and double-click editing (plan F-09: split from `attachTableEngineCellSelection`).
//
// **Design:** a class over the shared `TableEngineSelectionSurface` (composition). The gesture state the closure
// kept in `let` variables is private fields here (Encapsulation); each listener is a bound arrow property.

import type { RowData } from "@tanstack/react-table";

import { isSelectableColumn } from "./cell-selection-clipboard";
import { startTableEngineFillSession } from "./cell-selection-fill";
import { closestElement, getTableEngineBoundKey, isTableEngineInteractiveKeyTarget } from "./cell-selection-model";
import type { TableEngineSelectionSurface } from "./cell-selection-surface";

const PRIMARY_BUTTON = 0;

/** The control a two-step gesture guards, or `null`: checkboxes keep their one-click toggle and `data-cell-interactive` widgets own all their gestures. */
function twoStepControlOf(target: EventTarget | null): Element | null {
	if (!(target instanceof Element) || target.closest("[data-cell-interactive]") !== null || target.closest('[role="checkbox"], input[type="checkbox"]') !== null) {
		return null;
	}
	return target.closest("[data-cell-control]") ?? target.closest('button, a, select, input, textarea, [contenteditable], [role="combobox"]');
}

/** Swallows a click (capture listener), so a trigger under a finished drag never opens. */
function squelchClick(clickEvent: MouseEvent): void {
	clickEvent.stopPropagation();
	clickEvent.preventDefault();
}

/**
 * The pointer listeners for a grid's viewport.
 *
 * Custom-control cells follow a two-step gesture: the first click on an UNFOCUSED cell only focuses it, the second
 * activates the control, so moving the focus around never fires actions (single-click edit mode skips this). Drag-to-
 * select outranks in-cell controls: when a drag grew the range, the release click is swallowed in capture; the
 * selection key tells a drag from a motionless click.
 */
export class TableEngineSelectionPointer<TData extends RowData> {
	private readonly _surface: TableEngineSelectionSurface<TData>;
	private _pressedUnfocusedControl = false;
	private _dragStartedOnCell = false;
	private _dragStartSelectionKey = "";

	public constructor(surface: TableEngineSelectionSurface<TData>) {
		this._surface = surface;
	}

	/** Marks a plain press on an unfocused, selectable cell's control, and stops it before React's root delegation. */
	public readonly handleControlPointerDown = (event: PointerEvent): void => {
		const surface = this._surface;
		this._pressedUnfocusedControl = false;
		if (event.button !== PRIMARY_BUTTON || event.shiftKey || event.ctrlKey || event.metaKey || surface.props().tableLayout.cellEditMode === "click") {
			return;
		}
		const cell = twoStepControlOf(event.target)?.closest("td[data-col-id]") ?? null;
		if (cell === null || !surface.viewport.contains(cell) || cell.hasAttribute("data-cell-focused")) {
			return;
		}
		const column = surface
			.table()
			.getAllLeafColumns()
			.find((candidate) => candidate.id === cell.getAttribute("data-col-id"));
		if (column === undefined || !isSelectableColumn(column)) {
			return;
		}
		this._pressedUnfocusedControl = true;
		// Stops a pointerdown-opening trigger before React's root delegation sees it.
		event.stopPropagation();
	};

	/** Swallows the first step's click. */
	public readonly handleControlClick = (event: MouseEvent): void => {
		if (!this._pressedUnfocusedControl) {
			return;
		}
		this._pressedUnfocusedControl = false;
		event.preventDefault();
		event.stopPropagation();
	};

	/**
	 * The first step's mousedown: every root-delegated handler dies with this stop, the td's own focus logic included,
	 * so the selection start runs imperatively here.
	 */
	public readonly handleControlMouseDown = (event: MouseEvent): void => {
		if (!this._pressedUnfocusedControl) {
			return;
		}
		event.stopPropagation();
		event.preventDefault();
		const surface = this._surface;
		const cell = closestElement(event.target, "td[data-col-id]");
		const rowId = cell?.closest("tr[data-row-id]")?.getAttribute("data-row-id");
		const columnId = cell?.getAttribute("data-col-id");
		if (rowId === undefined || rowId === null || columnId === undefined || columnId === null) {
			return;
		}
		const table = surface.table();
		const cellApi = table
			.getRowsInDisplayOrder()
			.find((row) => row.id === rowId)
			?.getAllCellsByColumnId()[columnId];
		if (cellApi === undefined) {
			return;
		}
		if (surface.isRangeSelectionEnabled()) {
			cellApi.getSelectionStartHandler()(event);
		} else {
			table.setFocusedCell(rowId, columnId);
		}
		surface.focusTarget.focus();
		surface.nextFrame(surface.syncActiveDescendant);
	};

	/** The selection's size and bounds, to tell a drag that grew the range from a motionless click. */
	private selectionKey(): string {
		const table = this._surface.table();
		return `${String(table.getSelectedCellCount())}:${getTableEngineBoundKey(table)}`;
	}

	/** Ends a drag on the document's mouseup; a drag that grew the range swallows its release click. */
	public readonly handleDragMouseUp = (): void => {
		const { viewport } = this._surface;
		const wasDrag = this._dragStartedOnCell && this._surface.table().getSelectedCellCount() > 1 && this.selectionKey() !== this._dragStartSelectionKey;
		this._dragStartedOnCell = false;
		viewport.removeAttribute("data-cell-selecting");
		if (!wasDrag) {
			return;
		}
		viewport.addEventListener("click", squelchClick, { capture: true });
		setTimeout((): void => {
			viewport.removeEventListener("click", squelchClick, true);
		}, 0);
	};

	/** Starts a drag on a cell, reclaims focus after a modifier press, and starts the fill handle's session. */
	public readonly handleMouseDown = (event: MouseEvent): void => {
		if (event.button !== PRIMARY_BUTTON) {
			return;
		}
		const surface = this._surface;
		surface.nextFrame(surface.syncActiveDescendant);
		// A modifier press is a selection gesture all the way through: the grid reclaims focus one task later, after
		// the browser's focus default.
		if ((event.shiftKey || event.metaKey || event.ctrlKey) && surface.isRangeSelectionEnabled() && closestElement(event.target, "td[data-col-id]") !== null) {
			setTimeout((): void => {
				surface.focusTarget.focus();
			}, 0);
		}
		this._dragStartedOnCell = closestElement(event.target, "td") !== null;
		if (this._dragStartedOnCell) {
			this._dragStartSelectionKey = this.selectionKey();
			surface.viewport.setAttribute("data-cell-selecting", "");
		}
		if (closestElement(event.target, '[data-slot="table-engine-cell-fill-handle"]') === null) {
			return;
		}
		// Ahead of React's root delegation, so the td underneath never starts a range drag.
		event.preventDefault();
		event.stopPropagation();
		startTableEngineFillSession({ table: surface.table(), viewport: surface.viewport, onCellsChange: surface.onCellsChange() });
	};

	/** Single-click editing (opt-in): a plain click on the focused cell edits it. */
	public readonly handleClickToEdit = (event: MouseEvent): void => {
		if (this._surface.props().tableLayout.cellEditMode !== "click" || event.shiftKey || event.ctrlKey || event.metaKey || isTableEngineInteractiveKeyTarget(event.target)) {
			return;
		}
		if (closestElement(event.target, "td")?.hasAttribute("data-cell-focused") === true) {
			this._surface.requestCellEdit();
		}
	};

	/** Double-click opens the editor on the cell the first click focused. */
	public readonly handleDoubleClick = (event: MouseEvent): void => {
		if (!isTableEngineInteractiveKeyTarget(event.target) && closestElement(event.target, "td")?.hasAttribute("data-cell-focused") === true) {
			this._surface.requestCellEdit();
		}
	};
}
