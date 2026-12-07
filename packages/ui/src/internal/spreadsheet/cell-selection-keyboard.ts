// The cell selection's keyboard: navigation, range extension, select-all, copy/cut, editing keys and type-to-edit
// (plan F-09: split from the 150-line `handleKeyDown` inside `attachTableEngineCellSelection`).
//
// **Design:** a class over the shared `TableEngineSelectionSurface` (composition). `handleKeyDown` is a short
// dispatcher (Chain of Responsibility): each key family has its own method, which reports whether it took the key,
// so adding a key is one new method and one line in the chain (Open/Closed).

import { hasGlobalConstructor, LIST_SLOT_INDEX } from "@workspace/shared";
import type { RowData } from "@tanstack/react-table";

import { renderTableEngineClipboardHtml, serializeTableEngineClipboardText } from "./cell-selection-clipboard";
import {
	closestElement,
	extendTableEngineSelection,
	FOCUSED_CELL_SELECTOR,
	focusFirstTableEngineControl,
	getTableEngineActiveRegionGrid,
	getTableEngineAppendedRows,
	getTableEngineDomRowIds,
	getTableEnginePageJumpSize,
	isChord,
	isTableEngineInteractiveKeyTarget,
	KEY_DIRECTIONS,
	mirrorTableEngineDirection,
	PRINTABLE_KEY_LENGTH,
	type TableEngineClipboardWrite,
	type TableEngineStepDirection,
} from "./cell-selection-model";
import type { TableEngineSelectionSurface } from "./cell-selection-surface";

/** The keydown listener for a grid's viewport. */
export class TableEngineSelectionKeyboard<TData extends RowData> {
	private readonly _surface: TableEngineSelectionSurface<TData>;
	private readonly _clipboard: boolean;

	public constructor(surface: TableEngineSelectionSurface<TData>, clipboard: boolean) {
		this._surface = surface;
		this._clipboard = clipboard;
	}

	/**
	 * The keydown listener. A key on an appended row or an in-cell control keeps its native meaning (Escape on a
	 * control hands focus back to the grid); every other key goes down the chain until one family takes it.
	 *
	 * **How to use:** `viewport.addEventListener("keydown", keyboard.handleKeyDown)`.
	 */
	public readonly handleKeyDown = (event: KeyboardEvent): void => {
		if (event.defaultPrevented || this.handleOutsideGrid(event)) {
			return;
		}
		if (this.handleChord(event)) {
			return;
		}
		const arrowDirection = KEY_DIRECTIONS[event.key];
		if (arrowDirection !== undefined) {
			this.handleArrowKey(event, mirrorTableEngineDirection(arrowDirection, getComputedStyle(this._surface.viewport).direction === "rtl"));
			return;
		}
		if (this.handleJumpKey(event) || this.handleEditingKey(event)) {
			return;
		}
		this.handleTyping(event);
	};

	/** Keys on an appended row or an in-cell control: `true` when the key is theirs. */
	private handleOutsideGrid(event: KeyboardEvent): boolean {
		const { viewport } = this._surface;
		const appendedRow = closestElement(event.target, "tbody > tr:not([data-row-id])");
		if (appendedRow !== null && viewport.contains(appendedRow) && this.handleAppendedRowKey(event, appendedRow)) {
			return true;
		}
		if (!isTableEngineInteractiveKeyTarget(event.target)) {
			return false;
		}
		// The ARIA grid pattern's exit gesture: Escape on an in-cell control hands DOM focus back to the grid.
		const cell = closestElement(event.target, "td[data-col-id]");
		if (event.key === "Escape" && cell !== null && viewport.contains(cell)) {
			event.preventDefault();
			event.stopPropagation();
			this._surface.refocusGrid();
		}
		return true;
	}

	/** Arrow keys between appended rows, and from the first one back into the grid. */
	private handleAppendedRowKey(event: KeyboardEvent, appendedRow: Element): boolean {
		const appended = getTableEngineAppendedRows(this._surface.viewport);
		const index = appended.indexOf(appendedRow);
		// An id-less row that is NOT appended (expanded detail, the empty state) keeps every key native.
		if (index === -1 || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) {
			return true;
		}
		if (event.key === "ArrowDown") {
			if (focusFirstTableEngineControl(appended.at(index + 1))) {
				event.preventDefault();
			}
			return true;
		}
		if (index > 0 && focusFirstTableEngineControl(appended.at(index - 1))) {
			event.preventDefault();
			return true;
		}
		// Back into the grid, on whatever cell was focused last.
		this._surface.refocusGrid();
		event.preventDefault();
		return true;
	}

	/** Ctrl/Cmd+A selects every cell; Ctrl/Cmd+C / X copy or cut. AltGr arrives as Ctrl+Alt and types a character, so it is no shortcut. */
	private handleChord(event: KeyboardEvent): boolean {
		if (!((event.metaKey || event.ctrlKey) && !event.altKey)) {
			return false;
		}
		const surface = this._surface;
		if (isChord(event, "a")) {
			if (surface.isRangeSelectionEnabled()) {
				surface.table().selectAllCells();
				surface.nextFrame(surface.syncActiveDescendant);
			}
			event.preventDefault();
			return true;
		}
		if (!this._clipboard || !(isChord(event, "c") || isChord(event, "x"))) {
			return false;
		}
		const cut = isChord(event, "x");
		event.preventDefault();
		void this.writeSelectionToClipboard().then((written): void => {
			if (written === null) {
				return;
			}
			surface.props().onCellsCopy?.({ ...written, cut });
			if (cut) {
				surface.dispatchClear("cut", true);
			}
		});
		return true;
	}

	/**
	 * Writes the active region to the clipboard. A focused grid is neither a text selection nor an editable target, so
	 * the browser fires no native copy event for Cmd/Ctrl+C: this writes through the async Clipboard API (secure
	 * contexts), both flavours when possible. `null` when nothing reached the clipboard.
	 */
	private async writeSelectionToClipboard(): Promise<TableEngineClipboardWrite | null> {
		const grid = getTableEngineActiveRegionGrid(this._surface.table(), this._surface.viewport);
		if (grid === null || !("clipboard" in navigator)) {
			return null;
		}
		const text = serializeTableEngineClipboardText(grid);
		try {
			if (hasGlobalConstructor("ClipboardItem")) {
				await navigator.clipboard.write([
					new ClipboardItem({
						"text/plain": new Blob([text], { type: "text/plain" }),
						"text/html": new Blob([renderTableEngineClipboardHtml(grid)], { type: "text/html" }),
					}),
				]);
			} else {
				await navigator.clipboard.writeText(text);
			}
		} catch {
			// Permission denied: nothing reached the clipboard, so nothing is reported.
			return null;
		}
		return { text, grid };
	}

	/** Arrows: a step, a Shift extension, or with Ctrl/Cmd a jump to the grid's edge; ArrowDown from the last row enters the appended region. */
	private handleArrowKey(event: KeyboardEvent, direction: TableEngineStepDirection): void {
		const surface = this._surface;
		const table = surface.table();
		const extend = event.shiftKey && surface.isRangeSelectionEnabled();
		if (event.metaKey || event.ctrlKey) {
			const jumped =
				direction === "up"
					? surface.jumpFocus("first", "same", extend)
					: direction === "down"
						? surface.jumpFocus("last", "same", extend)
						: surface.jumpFocus("same", direction === "left" ? "first" : "last", extend);
			if (jumped) {
				event.preventDefault();
			}
			return;
		}
		if (direction === "down" && !event.shiftKey) {
			const focused = table.getFocusedCell();
			const lastRenderedId = getTableEngineDomRowIds(surface.viewport).at(-1);
			if (focused !== undefined && focused.row.id === lastRenderedId && focusFirstTableEngineControl(getTableEngineAppendedRows(surface.viewport).at(LIST_SLOT_INDEX.first))) {
				event.preventDefault();
				return;
			}
		}
		event.preventDefault();
		if (extend) {
			const corner = extendTableEngineSelection(table, surface.viewport, direction);
			surface.scrollFocusedIntoView(undefined, corner ?? undefined);
			return;
		}
		surface.moveFocusVisual(direction);
		surface.scrollFocusedIntoView();
	}

	/** Home/End (row start or end; with Ctrl/Cmd, the grid's corners) and PageUp/PageDown. */
	private handleJumpKey(event: KeyboardEvent): boolean {
		const surface = this._surface;
		const extend = event.shiftKey && surface.isRangeSelectionEnabled();
		let jumped: boolean;
		if (event.key === "Home" || event.key === "End") {
			const edge = event.key === "Home" ? "first" : "last";
			jumped = event.metaKey || event.ctrlKey ? surface.jumpFocus(edge, edge, extend) : surface.jumpFocus("same", edge, extend);
		} else if (event.key === "PageUp" || event.key === "PageDown") {
			const delta = (event.key === "PageUp" ? -1 : 1) * getTableEnginePageJumpSize(surface.viewport);
			jumped = surface.jumpFocus({ delta }, "same", extend);
		} else {
			return false;
		}
		if (jumped) {
			event.preventDefault();
		}
		return true;
	}

	/** Enter, F2, Tab, Delete/Backspace and Escape. */
	private handleEditingKey(event: KeyboardEvent): boolean {
		const surface = this._surface;
		const table = surface.table();
		switch (event.key) {
			case "Enter":
				// Enter opens the editor when one is wired; the move-down stays the fallback.
				if (event.shiftKey || !surface.requestCellEdit()) {
					surface.moveFocusVisual(event.shiftKey ? "up" : "down");
					surface.scrollFocusedIntoView();
				}
				event.preventDefault();
				return true;
			case "F2":
				if (surface.requestCellEdit()) {
					event.preventDefault();
				}
				return true;
			case "Tab": {
				const before = table.getFocusedCell();
				// Logical directions: Tab means "next cell" in both reading directions.
				surface.moveFocusVisual(event.shiftKey ? "left" : "right");
				const after = table.getFocusedCell();
				// Trap Tab only while it moved; at the edges focus leaves the grid.
				if (after !== undefined && after.id !== before?.id) {
					event.preventDefault();
					surface.scrollFocusedIntoView();
				}
				return true;
			}
			case "Delete":
			case "Backspace":
				if (surface.dispatchClear("clear", false)) {
					event.preventDefault();
				}
				return true;
			case "Escape":
				// Consumed only while there is a selection, so a grid in a dialog still lets Escape close it.
				if (table.getCellSelectionBounds().length > 0) {
					surface.clearSelection();
					event.preventDefault();
					event.stopPropagation();
				}
				return true;
			default:
				return false;
		}
	}

	/** Space toggles a checkbox cell; a printable character opens the editor seeded with it; a Space that opened nothing never scrolls the page. */
	private handleTyping(event: KeyboardEvent): void {
		const surface = this._surface;
		if (event.key === " ") {
			const checkbox = surface.viewport.querySelector(FOCUSED_CELL_SELECTOR)?.querySelector<HTMLElement>('[role="checkbox"], input[type="checkbox"]');
			if (checkbox !== null && checkbox !== undefined) {
				checkbox.click();
				event.preventDefault();
				return;
			}
		}
		// Plain Ctrl/Cmd chords stay shortcuts; Ctrl+Alt (AltGr) and Alt type characters.
		if (event.key.length === PRINTABLE_KEY_LENGTH && !event.metaKey && !(event.ctrlKey && !event.altKey) && surface.requestCellEdit(event.key)) {
			event.preventDefault();
			return;
		}
		if (event.key === " " && surface.table().getFocusedCell() !== undefined) {
			event.preventDefault();
		}
	}
}
