// The cell selection's native clipboard events: copy, cut and paste on the grid (plan F-09: split from
// `attachTableEngineCellSelection`). Keyboard copy through the async Clipboard API lives in the keyboard handler.
//
// **Design:** a class over the shared `TableEngineSelectionSurface` (composition); each listener is a bound arrow
// property, so it can be added and removed as is.

import type { RowData } from "@tanstack/react-table";

import { parseTableEngineClipboardText, renderTableEngineClipboardHtml, serializeTableEngineClipboardText } from "./cell-selection-clipboard";
import { buildTableEnginePasteDetails, getTableEngineActiveRegionGrid, isTableEngineEditableTarget, selectTableEngineRegion } from "./cell-selection-model";
import type { TableEngineSelectionSurface } from "./cell-selection-surface";

/** The copy, cut and paste listeners for a grid's viewport. Editable targets (an open editor, an input) keep their native behaviour. */
export class TableEngineSelectionClipboard<TData extends RowData> {
	private readonly _surface: TableEngineSelectionSurface<TData>;

	public constructor(surface: TableEngineSelectionSurface<TData>) {
		this._surface = surface;
	}

	/** Copies the active region as TSV and HTML. */
	public readonly handleCopy = (event: ClipboardEvent): void => {
		if (!isTableEngineEditableTarget(event.target)) {
			this.copySelection(event, false);
		}
	};

	/** Copies the active region, then reports its clear as one `onCellsChange` batch. */
	public readonly handleCut = (event: ClipboardEvent): void => {
		if (!isTableEngineEditableTarget(event.target) && this.copySelection(event, true)) {
			this._surface.dispatchClear("cut", true);
		}
	};

	/** Pastes TSV text over the selection as one `onCellsChange` batch; the pasted region becomes the selection (single mode keeps the focused cell). */
	public readonly handlePaste = (event: ClipboardEvent): void => {
		const surface = this._surface;
		if (isTableEngineEditableTarget(event.target)) {
			return;
		}
		const onCellsChange = surface.onCellsChange();
		const text = event.clipboardData?.getData("text/plain") ?? "";
		if (onCellsChange === undefined || text === "") {
			return;
		}
		event.preventDefault();
		const table = surface.table();
		const result = buildTableEnginePasteDetails(table, parseTableEngineClipboardText(text), surface.viewport);
		if (result === null) {
			return;
		}
		onCellsChange(result.details);
		if (surface.isRangeSelectionEnabled()) {
			selectTableEngineRegion(table, result.target);
		}
	};

	/** Writes the active region into the event's clipboard data; `false` when there is nothing to copy. */
	private copySelection(event: ClipboardEvent, cut: boolean): boolean {
		const grid = getTableEngineActiveRegionGrid(this._surface.table(), this._surface.viewport);
		const data = event.clipboardData;
		if (grid === null || data === null) {
			return false;
		}
		event.preventDefault();
		const text = serializeTableEngineClipboardText(grid);
		data.setData("text/plain", text);
		data.setData("text/html", renderTableEngineClipboardHtml(grid));
		this._surface.props().onCellsCopy?.({ text, grid, cut });
		return true;
	}
}
