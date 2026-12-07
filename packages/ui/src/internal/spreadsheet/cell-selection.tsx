"use client";

// ============================================================
// internal/spreadsheet/cell-selection.tsx
//
// The spreadsheet layer of the data grid: a headless controller that adds
// keyboard navigation, clipboard copy / cut / paste (TSV + HTML), clear,
// type-to-edit, a built-in free-text editor and the fill-handle drag to a
// grid whose `tableLayout.cellSelection` is on. Mount it once inside
// `<TableEngine>`, next to the table. Selection state itself is TanStack v9's
// `cellSelectionFeature` (registered by `tableEngineFeatures`); this module
// never owns data — every write reaches the consumer as ONE
// `onCellsChange` batch per operation.
//
// The listeners attach to the grid's own body viewport, whose table receives
// DOM focus (the container-focus model with `aria-activedescendant`), so a
// virtualized row unmounting can never strand `document.activeElement`.
//
// Plan F-09 replaced the 719-line `attachTableEngineCellSelection` closure with classes, one per input path, over a
// shared surface: `cell-selection-surface.ts` (focus, scroll, jumps, editing), `cell-selection-keyboard.ts`,
// `cell-selection-clipboard-events.ts` and `cell-selection-pointer.ts`. This file wires them to a viewport and hosts
// the React controller and editor.
//
// **Design:** composition of single-responsibility handlers (each class owns its own gesture state); the controller
// reads the latest table and props through refs, so a re-render never re-attaches the listeners.
// ============================================================

import { useTableEngine, type TableEngineGridVisitor, type TableEngineLayoutProps, type TableEngineTypedGrid } from "../table-engine/table-engine";
import type { RowData } from "@tanstack/react-table";
import * as React from "react";
import { TableEngineSelectionClipboard } from "./cell-selection-clipboard-events";
import { TableEngineCellEditorOverlay, buildTableEngineEditDetails, findTableEngineBodyViewport, validateTableEngineEdit } from "./cell-selection-editor";
import { TableEngineSelectionKeyboard } from "./cell-selection-keyboard";
import {
	type TableEngineCellSelectionApi,
	type TableEngineEditorAdvance,
	type TableEngineEditorSession,
	type TableEngineFocusCellOptions,
	FOCUSED_CELL_SELECTOR,
	findTableEngineCellElement,
	findTableEngineFocusTarget,
	getTableEngineActiveBound,
	getTableEngineVisibleSelectedCellCount,
	pointTableEngineActiveDescendant,
	scrollTableEngineCellIntoView,
	toSnapshotBound,
} from "./cell-selection-model";
import { TableEngineSelectionPointer } from "./cell-selection-pointer";
import { moveTableEngineFocusVisual, TableEngineSelectionSurface } from "./cell-selection-surface";

export { TableEngineSelectionBar, type TableEngineSelectionBarProps, tableEngineSelectionBarVariants } from "./cell-selection-bar";
export { parseTableEngineClipboardText, serializeTableEngineClipboardText, stringifyTableEngineCellValue, tileTableEngineClipboardBlock } from "./cell-selection-clipboard";
export {
	type TableEngineCellSelectionApi,
	type TableEngineClearSource,
	type TableEngineFocusCellOptions,
	type TableEnginePasteResult,
	type TableEnginePasteTarget,
	buildTableEngineClearDetails,
	buildTableEnginePasteDetails,
	getTableEngineActiveRegionGrid,
	getTableEngineVisibleSelectedCellCount,
	invertTableEngineCellsChange,
} from "./cell-selection-model";

interface TableEngineCellSelectionAttachOptions<TData extends RowData> {
	readonly viewport: HTMLElement;
	readonly keyboard: boolean;
	readonly clipboard: boolean;
	/** Latest typed grid (table + write callbacks), read at event time. */
	readonly getGrid: () => TableEngineTypedGrid<TData>;
	/** Latest TData-free grid props, read at event time. */
	readonly getProps: () => TableEngineLayoutProps;
	readonly openEditor: (session: TableEngineEditorSession) => void;
	readonly registerApi: (api: TableEngineCellSelectionApi | null) => void;
}

/** Reports every selection change through `onCellSelectionChange`; the snapshot is only built when a callback is wired. */
function subscribeSelectionChanges<TData extends RowData>(surface: TableEngineSelectionSurface<TData>): { readonly unsubscribe: () => void } {
	return surface.table().atoms.cellSelection.subscribe((): void => {
		const { onCellSelectionChange } = surface.props();
		if (onCellSelectionChange === undefined) {
			return;
		}
		const table = surface.table();
		const focusedCell = table.getFocusedCell();
		const activeBound = getTableEngineActiveBound(table);
		onCellSelectionChange({
			focused: focusedCell === undefined ? null : { rowId: focusedCell.row.id, columnId: focusedCell.column.id },
			bounds: table.getCellSelectionBounds().map(toSnapshotBound),
			activeBound: activeBound === null ? null : toSnapshotBound(activeBound),
			visibleCellCount: getTableEngineVisibleSelectedCellCount(table, surface.viewport),
		});
	});
}

/** Makes the grid a keyboard target (`tabIndex` 0, no whole-grid outline: the focused CELL ring is the indicator), and returns the restore. */
function claimKeyboardFocus(focusTarget: HTMLElement): () => void {
	const previousTabIndex = focusTarget.getAttribute("tabindex");
	const previousOutline = focusTarget.style.outline;
	focusTarget.tabIndex = 0;
	focusTarget.style.outline = "none";
	return (): void => {
		if (previousTabIndex === null) {
			focusTarget.removeAttribute("tabindex");
		} else {
			focusTarget.setAttribute("tabindex", previousTabIndex);
		}
		focusTarget.style.outline = previousOutline;
		focusTarget.removeAttribute("aria-activedescendant");
	};
}

/**
 * Wires every listener onto one body viewport and returns the teardown. It reads the latest table and props through
 * the getters, so React re-renders never re-attach it.
 */
function attachTableEngineCellSelection<TData extends RowData>({
	viewport,
	keyboard,
	clipboard,
	getGrid,
	getProps,
	openEditor,
	registerApi,
}: TableEngineCellSelectionAttachOptions<TData>): () => void {
	const surface = new TableEngineSelectionSurface<TData>({ viewport, getGrid, getProps, openEditor });
	const pointer = new TableEngineSelectionPointer(surface);
	registerApi({
		focusCell: (rowId: string, columnId: string, options?: TableEngineFocusCellOptions): void => {
			surface.focusCell(rowId, columnId, options);
		},
		clearSelection: (): void => {
			surface.clearSelection();
		},
		scrollToCell: (rowId: string, columnId: string): void => {
			scrollTableEngineCellIntoView(findTableEngineCellElement(viewport, rowId, columnId));
		},
	});
	const teardowns: (() => void)[] = [];
	if (keyboard) {
		const keys = new TableEngineSelectionKeyboard(surface, clipboard);
		teardowns.push(claimKeyboardFocus(surface.focusTarget));
		viewport.addEventListener("keydown", keys.handleKeyDown);
		teardowns.push((): void => {
			viewport.removeEventListener("keydown", keys.handleKeyDown);
		});
	}
	if (clipboard) {
		const events = new TableEngineSelectionClipboard(surface);
		viewport.addEventListener("copy", events.handleCopy);
		viewport.addEventListener("cut", events.handleCut);
		viewport.addEventListener("paste", events.handlePaste);
		teardowns.push((): void => {
			viewport.removeEventListener("copy", events.handleCopy);
			viewport.removeEventListener("cut", events.handleCut);
			viewport.removeEventListener("paste", events.handlePaste);
		});
	}
	viewport.addEventListener("pointerdown", pointer.handleControlPointerDown);
	viewport.addEventListener("mousedown", pointer.handleControlMouseDown);
	viewport.addEventListener("click", pointer.handleControlClick);
	viewport.addEventListener("mousedown", pointer.handleMouseDown);
	viewport.addEventListener("click", pointer.handleClickToEdit);
	viewport.addEventListener("dblclick", pointer.handleDoubleClick);
	surface.ownerDocument.addEventListener("mouseup", pointer.handleDragMouseUp);
	const selectionSubscription = subscribeSelectionChanges(surface);

	return (): void => {
		for (const teardown of teardowns) {
			teardown();
		}
		viewport.removeEventListener("pointerdown", pointer.handleControlPointerDown);
		viewport.removeEventListener("mousedown", pointer.handleControlMouseDown);
		viewport.removeEventListener("click", pointer.handleControlClick);
		viewport.removeEventListener("mousedown", pointer.handleMouseDown);
		viewport.removeEventListener("click", pointer.handleClickToEdit);
		viewport.removeEventListener("dblclick", pointer.handleDoubleClick);
		surface.ownerDocument.removeEventListener("mouseup", pointer.handleDragMouseUp);
		viewport.removeAttribute("data-cell-selecting");
		selectionSubscription.unsubscribe();
		surface.dispose();
		registerApi(null);
	};
}

interface TableEngineCellSelectionControllerProps<TData extends RowData> {
	readonly grid: TableEngineTypedGrid<TData>;
	readonly keyboard: boolean;
	readonly clipboard: boolean;
	readonly registerApi: (api: TableEngineCellSelectionApi | null) => void;
}

/**
 * Attaches the listeners to the grid's body viewport while selection is on. Latest-value refs: the attached listeners
 * read the current table and props at event time, so a re-render never re-attaches them.
 */
function useCellSelectionAttachment<TData extends RowData>(
	options: TableEngineCellSelectionControllerProps<TData> & { readonly viewport: HTMLElement | null; readonly enabled: boolean; readonly props: TableEngineLayoutProps },
	openEditor: (session: TableEngineEditorSession) => void,
): React.RefObject<TableEngineTypedGrid<TData>> {
	const { grid, props, viewport, enabled, keyboard, clipboard, registerApi } = options;
	const gridRef = React.useRef(grid);
	const propsRef = React.useRef(props);
	React.useLayoutEffect((): void => {
		gridRef.current = grid;
		propsRef.current = props;
	});
	const { atoms } = grid.table;
	React.useEffect((): (() => void) | undefined => {
		if (!enabled || viewport === null) {
			return undefined;
		}
		return attachTableEngineCellSelection({
			viewport,
			keyboard,
			clipboard,
			getGrid: (): TableEngineTypedGrid<TData> => gridRef.current,
			getProps: (): TableEngineLayoutProps => propsRef.current,
			openEditor,
			registerApi,
		});
	}, [enabled, viewport, keyboard, clipboard, registerApi, atoms, openEditor]);
	return gridRef;
}

/** Flags the viewport while an editor is open: the overlay covers the cell but not the fill handle, which hides as it does during a drag. */
function useEditingFlag(viewport: HTMLElement | null, editorSession: TableEngineEditorSession | null): void {
	React.useEffect((): (() => void) | undefined => {
		if (viewport === null || editorSession === null) {
			return undefined;
		}
		viewport.setAttribute("data-cell-editing", "");
		return (): void => {
			viewport.removeAttribute("data-cell-editing");
		};
	}, [viewport, editorSession]);
}

/**
 * The frame that hands focus back to the grid after an editor closes. Kept so a grid that leaves the page before the
 * frame runs drops it, instead of focusing and scrolling elements that are no longer in the document.
 */
function useRefocusFrame(): React.RefObject<number | null> {
	const refocusFrameRef = React.useRef<number | null>(null);
	React.useEffect(
		() => (): void => {
			if (refocusFrameRef.current !== null) {
				cancelAnimationFrame(refocusFrameRef.current);
			}
		},
		[],
	);
	return refocusFrameRef;
}

function TableEngineCellSelectionController<TData extends RowData>({
	grid,
	keyboard,
	clipboard,
	registerApi,
}: TableEngineCellSelectionControllerProps<TData>): React.JSX.Element {
	const { props } = useTableEngine();
	const enabled = props.tableLayout.cellSelection;
	const [viewportEl, setViewportEl] = React.useState<HTMLElement | null>(null);
	const [editorSession, setEditorSession] = React.useState<TableEngineEditorSession | null>(null);
	const gridRef = useCellSelectionAttachment({ grid, keyboard, clipboard, registerApi, viewport: viewportEl, enabled, props }, setEditorSession);
	useEditingFlag(viewportEl, editorSession);
	const refocusFrameRef = useRefocusFrame();
	// The anchor resolves the grid's body viewport once the whole tree is committed (ref callbacks run after every DOM
	// node of the commit exists).
	const handleAnchorRef = React.useCallback(
		(anchor: HTMLSpanElement | null): void => {
			setViewportEl(anchor === null || !enabled ? null : findTableEngineBodyViewport(anchor));
		},
		[enabled],
	);
	const closeEditorSession = React.useCallback((): void => {
		setEditorSession(null);
	}, []);

	return (
		<>
			<span ref={handleAnchorRef} hidden data-slot="cell-selection" />
			{enabled && viewportEl !== null && editorSession !== null ? (
				<TableEngineCellEditorHost
					key={`${editorSession.rowId}:${editorSession.columnId}`}
					viewport={viewportEl}
					session={editorSession}
					gridRef={gridRef}
					refocusFrameRef={refocusFrameRef}
					enterAdvance={props.tableLayout.cellEditEnterAdvance}
					onClose={closeEditorSession}
				/>
			) : null}
		</>
	);
}

interface TableEngineCellEditorHostProps<TData extends RowData> {
	readonly viewport: HTMLElement;
	readonly session: TableEngineEditorSession;
	/** The latest typed grid, read when the editor finishes. */
	readonly gridRef: React.RefObject<TableEngineTypedGrid<TData>>;
	/** The controller's pending refocus frame; it outlives this editor, so the controller cancels it on unmount. */
	readonly refocusFrameRef: React.RefObject<number | null>;
	readonly enterAdvance: boolean;
	readonly onClose: () => void;
}

/** One open editor session: commits through the grid's change handler and hands focus back to the grid on close. */
function TableEngineCellEditorHost<TData extends RowData>({
	viewport,
	session,
	gridRef,
	refocusFrameRef,
	enterAdvance,
	onClose,
}: TableEngineCellEditorHostProps<TData>): React.JSX.Element {
	// Closing an editor finished with keys hands focus back to the grid (after
	// an optional advance); a blur-initiated close must NOT steal focus back.
	const close = React.useCallback(
		(advance: TableEngineEditorAdvance, refocus: boolean): void => {
			onClose();
			if (advance !== null) {
				moveTableEngineFocusVisual(gridRef.current.table, viewport, advance);
			}
			if (!refocus) {
				return;
			}
			if (refocusFrameRef.current !== null) {
				cancelAnimationFrame(refocusFrameRef.current);
			}
			refocusFrameRef.current = requestAnimationFrame((): void => {
				refocusFrameRef.current = null;
				const focusElement = findTableEngineFocusTarget(viewport);
				focusElement.focus();
				const cell = viewport.querySelector<HTMLElement>(FOCUSED_CELL_SELECTOR);
				pointTableEngineActiveDescendant(focusElement, cell);
				scrollTableEngineCellIntoView(cell);
			});
		},
		[viewport, gridRef, refocusFrameRef, onClose],
	);

	const commit = React.useCallback(
		(raw: string, advance: TableEngineEditorAdvance, refocus: boolean): void => {
			close(advance, refocus);
			const { onCellsChange, table } = gridRef.current;
			if (onCellsChange === undefined) {
				return;
			}
			const details = buildTableEngineEditDetails(table, session, raw);
			if (details !== null) {
				onCellsChange(details);
			}
		},
		[session, close, gridRef],
	);

	const cancel = React.useCallback((): void => {
		close(null, true);
	}, [close]);

	const validate = React.useCallback((raw: string): string | null => validateTableEngineEdit(gridRef.current.table, session, raw), [session, gridRef]);

	return <TableEngineCellEditorOverlay viewport={viewport} session={session} enterAdvance={enterAdvance} onCommit={commit} onCancel={cancel} validate={validate} />;
}

export interface TableEngineCellSelectionProps {
	/** Receives the controller's imperative API (also exposed through `ref`), e.g. for create-row flows. */
	readonly apiRef?: React.Ref<TableEngineCellSelectionApi>;
	/** Native copy, cut and paste handling. Defaults to `true`. */
	readonly clipboard?: boolean;
	/** Arrows (Ctrl/Cmd edge jumps), Home/End, PageUp/PageDown, Enter, F2, type-to-edit, Tab, Ctrl/Cmd+A, Delete, Escape. Defaults to `true`. */
	readonly keyboard?: boolean;
}

/**
 * Headless spreadsheet controller: keyboard navigation, clipboard, clear,
 * editing and the fill-handle drag. Mount once inside `<TableEngine>` (in the
 * same `TableEngineContainer` as the table) with `tableLayout.cellSelection` on.
 * Renders only a hidden anchor; its `ref` is the imperative
 * `TableEngineCellSelectionApi`.
 */
export const TableEngineCellSelection = React.forwardRef<TableEngineCellSelectionApi, TableEngineCellSelectionProps>(function TableEngineCellSelection(
	{ apiRef, clipboard = true, keyboard = true },
	ref,
): React.JSX.Element {
	const { withGrid } = useTableEngine();
	const implementationRef = React.useRef<TableEngineCellSelectionApi | null>(null);
	const registerApi = React.useCallback((api: TableEngineCellSelectionApi | null): void => {
		implementationRef.current = api;
	}, []);
	// Stable proxies: the listeners (and their API) attach after mount, and
	// re-attach when the viewport changes; callers keep one handle throughout.
	const createHandle = React.useCallback(
		(): TableEngineCellSelectionApi => ({
			focusCell: (rowId: string, columnId: string, options?: TableEngineFocusCellOptions): void => {
				implementationRef.current?.focusCell(rowId, columnId, options);
			},
			clearSelection: (): void => {
				implementationRef.current?.clearSelection();
			},
			scrollToCell: (rowId: string, columnId: string): void => {
				implementationRef.current?.scrollToCell(rowId, columnId);
			},
		}),
		[],
	);
	React.useImperativeHandle(ref, createHandle, [createHandle]);
	React.useImperativeHandle(apiRef, createHandle, [createHandle]);

	const visitor = React.useMemo(
		(): TableEngineGridVisitor<React.JSX.Element> => ({
			visit: (grid) => <TableEngineCellSelectionController grid={grid} keyboard={keyboard} clipboard={clipboard} registerApi={registerApi} />,
		}),
		[keyboard, clipboard, registerApi],
	);
	return withGrid(visitor);
});
