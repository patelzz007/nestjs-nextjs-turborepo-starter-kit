// The cell selection's model (enhancement 8.1: split from cell-selection.tsx): its constants and types, the selection and step arithmetic, the paste
// and clear details, and the key and jump helpers.

import { itemAt, LIST_SLOT_INDEX } from "@workspace/shared";
import {
	TABLE_ENGINE_PINNED_CELL_Z_INDEX,
	type TableEngineCell,
	type TableEngineCellAddress,
	type TableEngineCellChange,
	type TableEngineCellEditorControl,
	type TableEngineCellRejection,
	type TableEngineCellSelectionBound,
	type TableEngineCellsChangeDetails,
	type TableEngineColumn,
	type TableEngineColumnCellEdit,
	type TableEngineCoreTable,
	type TableEngineFeatures,
	getColumnHeaderLabel,
} from "../table-engine/table-engine";
import type { CellSelectionBounds, Row, RowData } from "@tanstack/react-table";
import {
	formatTableEngineCellValue,
	getTableEngineDisplayOrderedColumns,
	getTableEngineWritableCellEdit,
	isSelectableColumn,
	tileTableEngineClipboardBlock,
} from "./cell-selection-clipboard";

/** Gesture outlines and the editor sit above sticky pinned cells, below the sticky header (z-40). */
export const TABLE_ENGINE_GESTURE_LAYER_OFFSET = 5;
export const TABLE_ENGINE_GESTURE_Z_INDEX = TABLE_ENGINE_PINNED_CELL_Z_INDEX + TABLE_ENGINE_GESTURE_LAYER_OFFSET;

/** How often, and how far apart, `focusCell` retries while a freshly created row mounts. */
export const FOCUS_RETRY_ATTEMPTS = 12;
export const FOCUS_RETRY_DELAY_MS = 32;

/** PageUp/PageDown step when nothing is measurable (jsdom, a collapsed grid). */
export const PAGE_JUMP_FALLBACK_ROWS = 10;

/** Line-height fallbacks for the editor overlay when the cell's computed style is `normal`. */
export const LINE_HEIGHT_FONT_RATIO = 1.5;
export const DEFAULT_LINE_HEIGHT_PX = 20;

/** Half of a length: centring math (a row's middle, a centred line). */
export const HALF = 0.5;

/** A printable key reports one character in `KeyboardEvent.key`. */
export const PRINTABLE_KEY_LENGTH = 1;

export const ROW_SELECTOR = "tbody tr[data-row-id]";
export const FOCUSED_CELL_SELECTOR = "td[data-cell-focused]";
export const GRID_TABLE_SELECTOR = 'table[data-slot="table-engine-table"]';

// ── Types ──────────────────────────────────────────────────────────────────

/** A one-step direction in the grid. */
export type TableEngineStepDirection = "up" | "down" | "left" | "right";

/** Where a finished edit sends the focused cell, or `null` to stay. */
export type TableEngineEditorAdvance = TableEngineStepDirection | null;

export interface TableEngineFocusCellOptions {
	/** Also open the cell's editor, the way Enter would. */
	readonly edit?: boolean;
}

/** Imperative surface of the cell-selection controller. */
export interface TableEngineCellSelectionApi {
	/**
	 * Moves the grid's cell focus AND the document focus together, retrying
	 * briefly while the row mounts, so a freshly created row is typeable
	 * without an extra click. `edit: true` also opens the cell's editor.
	 */
	readonly focusCell: (rowId: string, columnId: string, options?: TableEngineFocusCellOptions) => void;
	/** Clears every range and the focused cell. */
	readonly clearSelection: () => void;
	/** Scrolls a rendered cell into view without moving focus. */
	readonly scrollToCell: (rowId: string, columnId: string) => void;
}

/** One open built-in editor: which cell, which control, and its text. */
export interface TableEngineEditorSession {
	readonly rowId: string;
	readonly columnId: string;
	readonly control: TableEngineCellEditorControl;
	/** What the editor opens with: the typed seed or the formatted value. */
	readonly initialValue: string;
	/** The formatted current value; an unchanged commit dispatches nothing. */
	readonly baseline: string;
	/** Accessible name of the overlay control, from the column's header. */
	readonly label: string;
}

/** The region a paste wrote, in display indexes. */
export interface TableEnginePasteTarget {
	/** Display indexes of the pasted region's first and last row. */
	readonly startRowIndex: number;
	readonly endRowIndex: number;
	/** How many rows a paste actually wrote (hidden rows are skipped). */
	readonly rowCount?: number;
	/** Display indexes of the pasted region's first and last column. */
	readonly startColumnIndex: number;
	readonly endColumnIndex: number;
}

/** What `buildTableEnginePasteDetails` returns: the batch and the region it covers. */
export interface TableEnginePasteResult<TData> {
	readonly details: TableEngineCellsChangeDetails<TData>;
	readonly target: TableEnginePasteTarget;
}

/** What one clipboard write produced. */
export interface TableEngineClipboardWrite {
	readonly text: string;
	readonly grid: string[][];
}

// ── Clipboard text: pure ───────────────────────────────────────────────────

/** The ids of the data rows the body currently renders, in DOM order. */
/**
 * The element of the container-focus model: the grid's table (it carries role="grid", so DOM focus and
 * aria-activedescendant live on it), or the body viewport itself where no table is drawn.
 */
export function findTableEngineFocusTarget(viewport: HTMLElement): HTMLElement {
	return viewport.querySelector<HTMLElement>(GRID_TABLE_SELECTOR) ?? viewport;
}

/** Points `focusTarget`'s aria-activedescendant at `cell`, or clears it when there is no cell or the cell has no id. */
export function pointTableEngineActiveDescendant(focusTarget: HTMLElement, cell: Element | null): void {
	if (cell !== null && cell.id !== "") {
		focusTarget.setAttribute("aria-activedescendant", cell.id);
	} else {
		focusTarget.removeAttribute("aria-activedescendant");
	}
}

/**
 * Runs `callback` on the next frame of `ownerWindow` while `viewport` is still on the page (a grid that left before
 * the frame ran has nothing to focus or scroll); at once where there is no window (a document without a view).
 */
export function onNextTableEngineFrame(ownerWindow: Window | null, viewport: HTMLElement, callback: () => void): void {
	if (ownerWindow === null) {
		callback();
		return;
	}
	ownerWindow.requestAnimationFrame((): void => {
		if (viewport.isConnected) {
			callback();
		}
	});
}

/**
 * Runs `attempt` now and, while it reports `false` (not done yet), again every `delayMs`, at most `retries` more times.
 * Each scheduled timer goes to `track`, so the owner can cancel a pending retry when it detaches.
 */
export function retryTableEngineAttempt(attempt: () => boolean, retries: number, delayMs: number, track: (timer: ReturnType<typeof setTimeout>) => void): void {
	if (attempt() || retries <= 0) {
		return;
	}
	track(
		setTimeout((): void => {
			retryTableEngineAttempt(attempt, retries - 1, delayMs, track);
		}, delayMs),
	);
}

/** One viewport's worth of data rows for PageUp/PageDown, less one row of overlap; a fixed count where nothing is measured. */
export function getTableEnginePageJumpSize(viewport: HTMLElement): number {
	const row = viewport.querySelector(ROW_SELECTOR);
	const scroller = findTableEngineScroller(viewport) ?? viewport;
	const rowHeight = row === null ? 0 : row.getBoundingClientRect().height;
	const viewHeight = scroller.clientHeight === 0 ? viewport.clientHeight : scroller.clientHeight;
	if (rowHeight === 0 || viewHeight === 0) {
		return PAGE_JUMP_FALLBACK_ROWS;
	}
	return Math.max(1, Math.floor(viewHeight / rowHeight) - 1);
}

/**
 * The rows appended after the data rows (the add-row affordance, a draft row), walked backwards from the end of the
 * body to the last data row. Hidden rows (a virtualizer's spacers) are skipped.
 */
export function getTableEngineAppendedRows(viewport: HTMLElement): Element[] {
	const appended: Element[] = [];
	let rowElement = viewport.querySelector("tbody > :last-child");
	while (rowElement !== null && !rowElement.hasAttribute("data-row-id")) {
		if (!rowElement.hasAttribute("aria-hidden")) {
			appended.unshift(rowElement);
		}
		rowElement = rowElement.previousElementSibling;
	}
	return appended;
}

/** Focuses the first enabled control of `row`; `true` only when it really took focus (a control may refuse it). */
export function focusFirstTableEngineControl(row: Element | undefined): boolean {
	const focusable = row?.querySelector<HTMLElement>('button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])') ?? null;
	if (focusable === null) {
		return false;
	}
	focusable.focus();
	return focusable.ownerDocument.activeElement === focusable;
}

/** An element's attribute as text, empty when the element has none. */
export function readTableEngineAttribute(element: Element, name: string): string {
	return element.getAttribute(name) ?? "";
}

export function getTableEngineDomRowIds(viewport: HTMLElement): string[] {
	const ids: string[] = [];
	for (const rowElement of viewport.querySelectorAll(ROW_SELECTOR)) {
		const id = rowElement.getAttribute("data-row-id");
		if (id !== null && id !== "") {
			ids.push(id);
		}
	}
	return ids;
}

/** The rendered `<tr>` of a row, matched by attribute value (no selector escaping needed). */
export function findTableEngineRowElement(viewport: HTMLElement, rowId: string): HTMLTableRowElement | null {
	for (const rowElement of viewport.querySelectorAll<HTMLTableRowElement>(ROW_SELECTOR)) {
		if (rowElement.getAttribute("data-row-id") === rowId) {
			return rowElement;
		}
	}
	return null;
}

/**
 * Where a rendered cell sits: its element, its row's place among the rendered rows and its own place among the
 * row's cells. Something drawn over the cell (the in-cell editor) is out of place once any of the three changes.
 */
export interface TableEngineCellPlace {
	readonly cell: HTMLTableCellElement;
	readonly rowIndex: number;
	readonly columnIndex: number;
}

/** The place of a cell as the body renders it now; `null` when the row or the cell is not rendered. */
export function readTableEngineCellPlace(viewport: HTMLElement, rowId: string, columnId: string): TableEngineCellPlace | null {
	const rowElement = findTableEngineRowElement(viewport, rowId);
	if (rowElement === null) {
		return null;
	}
	const cells = [...rowElement.querySelectorAll<HTMLTableCellElement>("td[data-col-id]")];
	const cell = cells.find((cellElement) => cellElement.getAttribute("data-col-id") === columnId);
	if (cell === undefined) {
		return null;
	}
	return { cell, rowIndex: getTableEngineDomRowIds(viewport).indexOf(rowId), columnIndex: cells.indexOf(cell) };
}

/**
 * Whether a cell is still where it was: the same element in the same row and column place. A cell that was never
 * placed, or is no longer rendered, is not.
 */
export function isSameTableEngineCellPlace(before: TableEngineCellPlace | null, after: TableEngineCellPlace | null): boolean {
	return before !== null && after !== null && after.cell === before.cell && after.rowIndex === before.rowIndex && after.columnIndex === before.columnIndex;
}

/** The rendered `<td>` of a cell. */
export function findTableEngineCellElement(viewport: HTMLElement, rowId: string, columnId: string): HTMLTableCellElement | null {
	const rowElement = findTableEngineRowElement(viewport, rowId);
	if (rowElement === null) {
		return null;
	}
	for (const cellElement of rowElement.querySelectorAll<HTMLTableCellElement>("td[data-col-id]")) {
		if (cellElement.getAttribute("data-col-id") === columnId) {
			return cellElement;
		}
	}
	return null;
}

/**
 * Ids of the rows the view can actually show: the page slice plus rows the
 * DOM renders outside it (pinned rows). Selection bounds live in
 * pre-paginated display order, so every batch walk filters rows through this
 * set — the cells a batch touches are exactly the cells the selection paints.
 * `null` when no row can be off-page (no viewport, or the page slice covers
 * the whole display order).
 */
export function getTableEngineRenderedRowIds<TData extends RowData>(table: TableEngineCoreTable<TData>, viewport: HTMLElement | null | undefined): Set<string> | null {
	if (viewport === null || viewport === undefined) {
		return null;
	}
	const pageRows = table.getRowModel().rows;
	if (pageRows.length === table.getRowsInDisplayOrder().length) {
		return null;
	}
	const rendered = new Set<string>(pageRows.map((row) => row.id));
	for (const id of getTableEngineDomRowIds(viewport)) {
		rendered.add(id);
	}
	return rendered;
}

export function isRenderedRow(rendered: Set<string> | null, rowId: string): boolean {
	return rendered === null || rendered.has(rowId);
}

/**
 * Cells of the current selection the view can show, under the same row
 * filter the batch builders use, so a count next to the selection always
 * matches what is painted and what a batch will touch.
 */
export function getTableEngineVisibleSelectedCellCount<TData extends RowData>(table: TableEngineCoreTable<TData>, viewport: HTMLElement | null): number {
	const bounds = table.getCellSelectionBounds();
	if (bounds.length === 0) {
		return 0;
	}
	const rows = table.getRowsInDisplayOrder();
	const columns = getTableEngineDisplayOrderedColumns(table);
	const rendered = getTableEngineRenderedRowIds(table, viewport);
	let count = 0;
	for (const bound of bounds) {
		let rowCount = 0;
		for (let rowIndex = bound.minRowIndex; rowIndex <= bound.maxRowIndex; rowIndex++) {
			const row = rows.at(rowIndex);
			if (row !== undefined && isRenderedRow(rendered, row.id)) {
				rowCount += 1;
			}
		}
		let columnCount = 0;
		for (let columnIndex = bound.minColumnIndex; columnIndex <= bound.maxColumnIndex; columnIndex++) {
			const column = columns.at(columnIndex);
			if (column !== undefined && isSelectableColumn(column)) {
				columnCount += 1;
			}
		}
		count += rowCount * columnCount;
	}
	return count;
}

export function boundContains(bound: CellSelectionBounds, rowIndex: number, columnIndex: number): boolean {
	return rowIndex >= bound.minRowIndex && rowIndex <= bound.maxRowIndex && columnIndex >= bound.minColumnIndex && columnIndex <= bound.maxColumnIndex;
}

/**
 * The bound of the ACTIVE (most recent) region: the one containing the
 * focused cell (the newest range's anchor), falling back to the geometric
 * last when the newest range was an exclude.
 */
export function getTableEngineActiveBound<TData extends RowData>(table: TableEngineCoreTable<TData>): CellSelectionBounds | null {
	const bounds = table.getCellSelectionBounds();
	const newest = bounds.at(-1);
	if (newest === undefined) {
		return null;
	}
	// The newest range's anchor is the focused cell; one on a row that no longer exists focuses nothing.
	const focused = table.getFocusedCell();
	if (focused === undefined) {
		return newest;
	}
	const rowIndex = focused.row.getDisplayIndex();
	const columnIndex = getTableEngineDisplayOrderedColumns(table).findIndex((column) => column.id === focused.column.id);
	return bounds.find((bound) => boundContains(bound, rowIndex, columnIndex)) ?? newest;
}

/** The step outcome: the target cell, the grid boundary, or `null` when the position is not resolvable here. */
export type TableEngineStepTarget = TableEngineCellAddress | "edge" | null;

/**
 * The cell one visual step away: selectable columns horizontally, RENDERED
 * row order vertically, so navigation crosses pinned rows and pagination
 * windows the feature's own move cannot resolve.
 */
export function getTableEngineStepTarget<TData extends RowData>(
	table: TableEngineCoreTable<TData>,
	viewport: HTMLElement,
	from: TableEngineCellAddress,
	direction: TableEngineStepDirection,
): TableEngineStepTarget {
	if (direction === "left" || direction === "right") {
		const selectable = getTableEngineDisplayOrderedColumns(table).filter((column) => isSelectableColumn(column));
		const index = selectable.findIndex((column) => column.id === from.columnId);
		if (index === -1) {
			return null;
		}
		const next = selectable.at(index + (direction === "right" ? 1 : -1));
		return next === undefined || index + (direction === "right" ? 1 : -1) < 0 ? "edge" : { rowId: from.rowId, columnId: next.id };
	}
	const renderedIds = getTableEngineDomRowIds(viewport);
	const index = renderedIds.indexOf(from.rowId);
	if (index === -1) {
		return null;
	}
	const nextIndex = index + (direction === "down" ? 1 : -1);
	const nextId = nextIndex < 0 ? undefined : renderedIds.at(nextIndex);
	return nextId === undefined ? "edge" : { rowId: nextId, columnId: from.columnId };
}

/** The active range's corner opposite the focused anchor: where a Shift-extend grows from. */
export function getTableEngineActiveCorner<TData extends RowData>(table: TableEngineCoreTable<TData>): TableEngineCellAddress | null {
	const focused = table.getFocusedCell();
	if (focused === undefined) {
		return null;
	}
	const bound = getTableEngineActiveBound(table);
	if (bound === null) {
		return null;
	}
	const rows = table.getRowsInDisplayOrder();
	const allColumns = getTableEngineDisplayOrderedColumns(table);
	const rowIndex = focused.row.getDisplayIndex();
	const columnIndex = allColumns.findIndex((column) => column.id === focused.column.id);
	// A bound's indices are positions in these same lists, so the focused cell only stands in for a list that changed.
	return {
		rowId: itemAt(rows, rowIndex === bound.minRowIndex ? bound.maxRowIndex : bound.minRowIndex, focused.row).id,
		columnId: itemAt(allColumns, columnIndex === bound.minColumnIndex ? bound.maxColumnIndex : bound.minColumnIndex, focused.column).id,
	};
}

export function getTableEngineBoundKey<TData extends RowData>(table: TableEngineCoreTable<TData>): string {
	const bounds = table.getCellSelectionBounds();
	const bound = bounds.at(-1);
	return bound === undefined
		? "none"
		: `${String(bounds.length)}:${String(bound.minRowIndex)}-${String(bound.maxRowIndex)}:${String(bound.minColumnIndex)}-${String(bound.maxColumnIndex)}`;
}

/**
 * Shift+Arrow: the feature keeps focus on the anchor and grows the range from
 * its active corner. When its own extend cannot resolve the step (a pinned
 * row), re-derive the corner from the bounds and step it in visual space.
 * Returns the corner the view should follow.
 */
export function extendTableEngineSelection<TData extends RowData>(
	table: TableEngineCoreTable<TData>,
	viewport: HTMLElement,
	direction: TableEngineStepDirection,
): TableEngineCellAddress | null {
	const before = getTableEngineBoundKey(table);
	table.extendCellSelection(direction);
	if (getTableEngineBoundKey(table) !== before) {
		return getTableEngineActiveCorner(table);
	}
	const focused = table.getFocusedCell();
	if (focused === undefined) {
		return null;
	}
	const active = getTableEngineActiveCorner(table) ?? { rowId: focused.row.id, columnId: focused.column.id };
	const target = getTableEngineStepTarget(table, viewport, active, direction);
	if (target === null || target === "edge") {
		return null;
	}
	table.selectCellRange({ anchorRowId: focused.row.id, anchorColumnId: focused.column.id, focusRowId: target.rowId, focusColumnId: target.columnId }, { mode: "replace" });
	return target;
}

/**
 * The active region as formatted strings, row-major. Columns opted out of
 * selection are compacted away and rows the view cannot show are skipped
 * when a viewport is given. `null` when nothing is selected.
 */
export function getTableEngineActiveRegionGrid<TData extends RowData>(table: TableEngineCoreTable<TData>, viewport?: HTMLElement | null): string[][] | null {
	const bound = getTableEngineActiveBound(table);
	if (bound === null) {
		return null;
	}
	const rows = table.getRowsInDisplayOrder();
	const columns = getTableEngineDisplayOrderedColumns(table);
	const rendered = getTableEngineRenderedRowIds(table, viewport);
	const grid: string[][] = [];

	for (let rowIndex = bound.minRowIndex; rowIndex <= bound.maxRowIndex; rowIndex++) {
		const row = rows.at(rowIndex);
		if (row === undefined || !isRenderedRow(rendered, row.id)) {
			continue;
		}
		const cells = row.getAllCellsByColumnId();
		const line: string[] = [];
		for (let columnIndex = bound.minColumnIndex; columnIndex <= bound.maxColumnIndex; columnIndex++) {
			const column = columns.at(columnIndex);
			if (column === undefined || !isSelectableColumn(column)) {
				continue;
			}
			line.push(formatTableEngineCellValue(column.columnDef.meta?.cellEdit, cells[column.id]?.getValue(), row.original));
		}
		grid.push(line);
	}

	return grid.length > 0 ? grid : null;
}

/** Which operation a clear batch reports. */
export type TableEngineClearSource = "clear" | "cut";

/**
 * A clear/cut batch over the selection's writable cells. Read-only columns
 * are skipped silently: clearing is an intent over what the grid owns.
 * `null` when nothing clears.
 */
export function buildTableEngineClearDetails<TData extends RowData>(
	table: TableEngineCoreTable<TData>,
	source: TableEngineClearSource,
	activeRegionOnly: boolean,
	viewport?: HTMLElement | null,
): TableEngineCellsChangeDetails<TData> | null {
	const activeBound = getTableEngineActiveBound(table);
	const activeBounds: CellSelectionBounds[] = activeBound === null ? [] : [activeBound];
	const bounds = activeRegionOnly ? activeBounds : table.getCellSelectionBounds();
	if (bounds.length === 0) {
		return null;
	}
	const rows = table.getRowsInDisplayOrder();
	const columns = getTableEngineDisplayOrderedColumns(table);
	const rendered = getTableEngineRenderedRowIds(table, viewport);
	const changes: TableEngineCellChange<TData>[] = [];

	for (const bound of bounds) {
		for (let rowIndex = bound.minRowIndex; rowIndex <= bound.maxRowIndex; rowIndex++) {
			const row = rows.at(rowIndex);
			if (row === undefined || !isRenderedRow(rendered, row.id)) {
				continue;
			}
			const cells = row.getAllCellsByColumnId();
			for (let columnIndex = bound.minColumnIndex; columnIndex <= bound.maxColumnIndex; columnIndex++) {
				const column = columns.at(columnIndex);
				if (column === undefined || !isSelectableColumn(column)) {
					continue;
				}
				const cellEdit = getTableEngineWritableCellEdit(column, row.original);
				if (cellEdit === null) {
					continue;
				}
				changes.push({ rowId: row.id, columnId: column.id, row: row.original, previousValue: cells[column.id]?.getValue(), value: cellEdit.clearValue ?? null });
			}
		}
	}

	return changes.length > 0 ? { source, changes, rejected: [] } : null;
}

export interface TableEngineIndexedColumn<TData extends RowData> {
	readonly column: TableEngineColumn<TData>;
	readonly displayIndex: number;
}

export interface TableEngineIndexedRow<TData extends RowData> {
	readonly row: Row<TableEngineFeatures, TData>;
	readonly displayIndex: number;
}

/** How many rows × columns a block writes over a region (Excel semantics). */
export function resolveTableEnginePasteSize(blockRows: number, blockColumns: number, regionRows: number, regionColumns: number): readonly [rows: number, columns: number] {
	if (blockRows === 1 && blockColumns === 1) {
		return [regionRows, regionColumns];
	}
	if (regionRows % blockRows === 0 && regionColumns % blockColumns === 0) {
		return [regionRows, regionColumns];
	}
	return [blockRows, blockColumns];
}

/**
 * The columns a paste writes, from the region's left edge in display order, and how many of them are inside the
 * region. Copy COMPACTS opt-out columns away, so paste maps block columns over the same compacted space, running past
 * the region for a wider block.
 */
function pasteTargetColumns<TData extends RowData>(
	columns: readonly TableEngineColumn<TData>[],
	minColumnIndex: number,
	maxColumnIndex: number,
): { readonly targetColumns: TableEngineIndexedColumn<TData>[]; readonly regionColumns: number } {
	const targetColumns: TableEngineIndexedColumn<TData>[] = [];
	let regionColumns = 0;
	columns.forEach((column, displayIndex): void => {
		if (displayIndex < minColumnIndex || !isSelectableColumn(column)) {
			return;
		}
		targetColumns.push({ column, displayIndex });
		if (displayIndex <= maxColumnIndex) {
			regionColumns += 1;
		}
	});
	return { targetColumns, regionColumns };
}

/** The next `rowCount` rows the view can show, from `startRowIndex`. */
function pasteTargetRows<TData extends RowData>(
	rows: readonly Row<TableEngineFeatures, TData>[],
	rendered: Set<string> | null,
	startRowIndex: number,
	rowCount: number,
): TableEngineIndexedRow<TData>[] {
	const targetRows: TableEngineIndexedRow<TData>[] = [];
	for (let rowIndex = startRowIndex; rowIndex < rows.length && targetRows.length < rowCount; rowIndex++) {
		const row = rows.at(rowIndex);
		if (row !== undefined && isRenderedRow(rendered, row.id)) {
			targetRows.push({ row, displayIndex: rowIndex });
		}
	}
	return targetRows;
}

/** Each target cell's change, or its rejection (read-only column, or text its parser refuses). */
function pasteCellChanges<TData extends RowData>(
	targetRows: readonly TableEngineIndexedRow<TData>[],
	writtenColumns: readonly TableEngineIndexedColumn<TData>[],
	tiled: readonly (readonly string[])[],
): { readonly changes: TableEngineCellChange<TData>[]; readonly rejected: TableEngineCellRejection[] } {
	const changes: TableEngineCellChange<TData>[] = [];
	const rejected: TableEngineCellRejection[] = [];
	targetRows.forEach(({ row }, rowOffset): void => {
		const cells = row.getAllCellsByColumnId();
		writtenColumns.forEach(({ column }, columnOffset): void => {
			// The tiled block is exactly rowCount × columnCount, so every offset here holds text.
			const raw = itemAt(itemAt(tiled, rowOffset, []), columnOffset, "");
			const cellEdit = getTableEngineWritableCellEdit(column, row.original);
			if (cellEdit === null) {
				rejected.push({ rowId: row.id, columnId: column.id, raw, reason: "readonly" });
				return;
			}
			const value = cellEdit.parse === undefined ? raw : cellEdit.parse(raw, row.original);
			if (value === undefined) {
				rejected.push({ rowId: row.id, columnId: column.id, raw, reason: "invalid" });
				return;
			}
			changes.push({ rowId: row.id, columnId: column.id, row: row.original, previousValue: cells[column.id]?.getValue(), value });
		});
	});
	return { changes, rejected };
}

/**
 * Resolves a parsed clipboard block into a paste batch, Excel semantics: a
 * 1×1 block fills the whole selected region; a block tiles when the region is
 * an exact multiple of it; otherwise it pastes once from the region's
 * top-left, clamped at the grid edges (rows are never grown).
 */
export function buildTableEnginePasteDetails<TData extends RowData>(
	table: TableEngineCoreTable<TData>,
	block: readonly (readonly string[])[],
	viewport?: HTMLElement | null,
): TableEnginePasteResult<TData> | null {
	if (block.length === 0) {
		return null;
	}
	const bound = getTableEngineActiveBound(table);
	if (bound === null) {
		return null;
	}
	const { targetColumns, regionColumns } = pasteTargetColumns(getTableEngineDisplayOrderedColumns(table), bound.minColumnIndex, bound.maxColumnIndex);
	// The target columns run in display order from the region's left edge, so the first one is inside the region
	// unless the region holds no selectable column at all.
	const firstColumn = targetColumns.at(LIST_SLOT_INDEX.first);
	if (firstColumn === undefined || firstColumn.displayIndex > bound.maxColumnIndex) {
		return null;
	}
	const blockColumns = block.reduce((max, line) => Math.max(max, line.length), 1);
	const regionRows = bound.maxRowIndex - bound.minRowIndex + 1;
	const [rowCount, columnCount] = resolveTableEnginePasteSize(block.length, blockColumns, regionRows, regionColumns);
	const startRowIndex = bound.minRowIndex;
	const targetRows = pasteTargetRows(table.getRowsInDisplayOrder(), getTableEngineRenderedRowIds(table, viewport), startRowIndex, rowCount);
	const writtenColumns = targetColumns.slice(0, columnCount);
	const { changes, rejected } = pasteCellChanges(targetRows, writtenColumns, tileTableEngineClipboardBlock(block, rowCount, columnCount));

	// Every target row × written column lands in `changes` or `rejected`, so the batch is empty exactly when no row
	// of the region can be shown. The written columns start at `firstColumn` and hold at least one column.
	const lastRow = targetRows.at(-1);
	if (lastRow === undefined) {
		return null;
	}
	const lastColumn = itemAt(writtenColumns, -1, firstColumn);
	return {
		details: { source: "paste", changes, rejected },
		target: {
			startRowIndex,
			endRowIndex: lastRow.displayIndex,
			rowCount: targetRows.length,
			startColumnIndex: firstColumn.displayIndex,
			endColumnIndex: lastColumn.displayIndex,
		},
	};
}

/**
 * The inverse batch: every change's value and previousValue swapped and
 * rejections dropped. Feed it through the same state update `onCellsChange`
 * uses to implement undo; inverting the inverse is redo.
 */
export function invertTableEngineCellsChange<TData>(details: TableEngineCellsChangeDetails<TData>): TableEngineCellsChangeDetails<TData> {
	return {
		source: details.source,
		changes: details.changes.map((change) => ({ ...change, value: change.previousValue, previousValue: change.value })),
		rejected: [],
	};
}

export function selectTableEngineRegion<TData extends RowData>(table: TableEngineCoreTable<TData>, target: TableEnginePasteTarget): void {
	const rows = table.getRowsInDisplayOrder();
	const columns = getTableEngineDisplayOrderedColumns(table);
	const anchorRow = rows.at(target.startRowIndex);
	const anchorColumn = columns.at(target.startColumnIndex);
	const focusRow = rows.at(Math.min(target.endRowIndex, rows.length - 1));
	const focusColumn = columns.at(target.endColumnIndex);
	if (anchorRow === undefined || anchorColumn === undefined || focusRow === undefined || focusColumn === undefined) {
		return;
	}
	table.selectCellRange({ anchorRowId: anchorRow.id, anchorColumnId: anchorColumn.id, focusRowId: focusRow.id, focusColumnId: focusColumn.id }, { mode: "replace" });
}

// ── Fill handle drag session ───────────────────────────────────────────────

/** A target that keeps its own keys and clipboard (editors, `data-cell-interactive` widgets). */
export function isTableEngineEditableTarget(target: EventTarget | null): boolean {
	return target instanceof Element && target.closest("input, textarea, select, [contenteditable], [data-cell-interactive]") !== null;
}

/** A target that keeps its own keys: editors plus in-cell buttons, links and checkboxes. */
export function isTableEngineInteractiveKeyTarget(target: EventTarget | null): boolean {
	return isTableEngineEditableTarget(target) || (target instanceof Element && target.closest('button, a, [role="checkbox"]') !== null);
}

export function closestElement(target: EventTarget | null, selector: string): Element | null {
	return target instanceof Element ? target.closest(selector) : null;
}

/** Scrolls a cell to the nearest edge instantly (an app-level smooth scroll would animate every keystroke). */
export function scrollTableEngineCellIntoView(cell: Element | null): void {
	cell?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
}

/** The nearest ancestor (or the element itself) that actually scrolls vertically. */
export function findTableEngineScroller(viewport: HTMLElement): HTMLElement | null {
	let scroller: HTMLElement | null = viewport;
	while (scroller !== null && scroller.scrollHeight <= scroller.clientHeight) {
		scroller = scroller.parentElement;
	}
	return scroller;
}

/** Where a jump lands vertically. */
export type TableEngineJumpRowTarget = "first" | "last" | "same" | { readonly delta: number };

/** Where a jump lands horizontally. */
export type TableEngineJumpColumnTarget = "first" | "last" | "same";

export function resolveTableEngineJumpRowIndex(rowTarget: TableEngineJumpRowTarget, rowIndex: number, rowCount: number): number {
	if (rowTarget === "first") {
		return 0;
	}
	if (rowTarget === "last") {
		return rowCount - 1;
	}
	if (rowTarget === "same") {
		return rowIndex;
	}
	return Math.min(rowCount - 1, Math.max(0, rowIndex + rowTarget.delta));
}

export const KEY_DIRECTIONS: Readonly<Record<string, TableEngineStepDirection>> = {
	ArrowUp: "up",
	ArrowDown: "down",
	ArrowLeft: "left",
	ArrowRight: "right",
};

export function mirrorTableEngineDirection(direction: TableEngineStepDirection, rtl: boolean): TableEngineStepDirection {
	if (!rtl || direction === "up" || direction === "down") {
		return direction;
	}
	return direction === "left" ? "right" : "left";
}

export function isChord(event: KeyboardEvent, letter: string): boolean {
	return event.key.toLowerCase() === letter || event.code === `Key${letter.toUpperCase()}`;
}

export function toSnapshotBound(bound: CellSelectionBounds): TableEngineCellSelectionBound {
	return { minRowIndex: bound.minRowIndex, maxRowIndex: bound.maxRowIndex, minColumnIndex: bound.minColumnIndex, maxColumnIndex: bound.maxColumnIndex };
}

/** The editor's session for the focused cell, or `null` when its column has no built-in control. */
export function buildTableEngineEditorSession<TData extends RowData>(
	cell: TableEngineCell<TData>,
	cellEdit: TableEngineColumnCellEdit,
	initialText: string | undefined,
): TableEngineEditorSession | null {
	const { control } = cellEdit;
	if (control === undefined) {
		return null;
	}
	const baseline = formatTableEngineCellValue(cellEdit, cell.getValue(), cell.row.original);
	return {
		rowId: cell.row.id,
		columnId: cell.column.id,
		control,
		initialValue: initialText ?? baseline,
		baseline,
		label: getColumnHeaderLabel(cell.column),
	};
}
