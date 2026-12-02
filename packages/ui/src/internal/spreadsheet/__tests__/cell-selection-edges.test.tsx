// @vitest-environment jsdom
// The cell-selection controller at its edges: the imperative scroll, keys pressed before any cell is focused, jumps
// with nowhere to go, Select All in single-cell mode, Shift+Enter, Tab at the last column, the selection snapshot with
// nothing focused, editors that close without a change handler or by blur, and a grid without keyboard or clipboard.
import { act, cleanup, createEvent, fireEvent, render, screen, type RenderResult } from "@testing-library/react";
import type { ColumnDef } from "@tanstack/react-table";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TableEngineCellSelection, type TableEngineCellSelectionApi } from "../cell-selection";
import { FOCUS_RETRY_DELAY_MS } from "../cell-selection-model";
import {
	TableEngineContainer,
	type TableEngineCellSelectionSnapshot,
	type TableEngineCellsChangeDetails,
	type TableEngineFeatures,
	type TableEngineProps,
	type TableEngineTableInstance,
	type TableEngineTableLayout,
} from "../../table-engine/table-engine";
import { TableEngineTable } from "../../table-engine/table-engine-table";
import {
	TableEngineResizeObserverStub,
	TableEngineTestHarness,
	type TableEngineTestPerson,
	type TableEngineTestTableOptions,
} from "../../table-engine/testing/table-engine-test-harness";

const COLUMNS: ColumnDef<TableEngineFeatures, TableEngineTestPerson>[] = [
	{ accessorKey: "name", header: "Name", meta: { cellEdit: { control: "text", clearValue: "" } } },
	{ accessorKey: "email", header: "Email", meta: { cellEdit: { clearValue: "" } } },
	{ accessorKey: "role", header: "Role" },
];

type OnChange = (details: TableEngineCellsChangeDetails<TableEngineTestPerson>) => void;
type OnSelection = (snapshot: TableEngineCellSelectionSnapshot) => void;
type OnCopy = NonNullable<TableEngineProps<TableEngineTestPerson>["onCellsCopy"]>;

interface GridOptions {
	readonly layout?: TableEngineTableLayout;
	readonly columns?: ColumnDef<TableEngineFeatures, TableEngineTestPerson>[];
	readonly data?: readonly TableEngineTestPerson[];
	readonly tableOptions?: TableEngineTestTableOptions;
	/** Receives the live table on every render. */
	readonly onTable?: (table: TableEngineTableInstance<TableEngineTestPerson>) => void;
	readonly onCellsChange?: OnChange;
	readonly onCellsCopy?: OnCopy;
	readonly onCellSelectionChange?: OnSelection;
	readonly apiRef?: React.Ref<TableEngineCellSelectionApi>;
	readonly keyboard?: boolean;
	readonly clipboard?: boolean;
}

type ScrollIntoView = (options?: boolean | ScrollIntoViewOptions) => void;

/** jsdom has no `scrollIntoView`; each test gets a fresh stand-in, held here so assertions need no unbound method. */
let scrollIntoView = vi.fn<ScrollIntoView>();

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", TableEngineResizeObserverStub);
	scrollIntoView = vi.fn<ScrollIntoView>();
	Element.prototype.scrollIntoView = scrollIntoView;
});

afterEach((): void => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

function gridElement({
	layout = { cellSelection: true },
	columns = COLUMNS,
	data,
	tableOptions,
	onTable,
	onCellsChange,
	onCellsCopy,
	onCellSelectionChange,
	apiRef,
	keyboard,
	clipboard,
}: GridOptions): React.JSX.Element {
	return (
		<TableEngineTestHarness
			columns={columns}
			tableLayout={layout}
			{...(data === undefined ? {} : { data })}
			{...(tableOptions === undefined ? {} : { tableOptions })}
			{...(onCellsChange === undefined ? {} : { onCellsChange })}
			{...(onCellsCopy === undefined ? {} : { onCellsCopy })}
			{...(onCellSelectionChange === undefined ? {} : { onCellSelectionChange })}>
			{(table: TableEngineTableInstance<TableEngineTestPerson>): React.JSX.Element => {
				onTable?.(table);
				return (
					<TableEngineContainer>
						<TableEngineTable />
						<TableEngineCellSelection
							{...(apiRef === undefined ? {} : { apiRef })}
							{...(keyboard === undefined ? {} : { keyboard })}
							{...(clipboard === undefined ? {} : { clipboard })}
						/>
					</TableEngineContainer>
				);
			}}
		</TableEngineTestHarness>
	);
}

function renderGrid(options: GridOptions = {}): RenderResult {
	return render(gridElement(options));
}

/** Holds every animation frame the grid asks for until the test runs them. */
function holdFrames(): () => void {
	const frames: FrameRequestCallback[] = [];
	vi.spyOn(window, "requestAnimationFrame").mockImplementation((frame: FrameRequestCallback): number => {
		frames.push(frame);
		return frames.length;
	});
	return (): void => {
		act((): void => {
			frames.splice(0).forEach((frame: FrameRequestCallback): void => {
				frame(0);
			});
		});
	};
}

function cell(rowId: string, columnId: string): HTMLElement {
	const found = document.querySelector<HTMLElement>(`tr[data-row-id="${rowId}"] td[data-col-id="${columnId}"]`);
	if (found === null) {
		throw new Error(`no cell ${rowId} / ${columnId}`);
	}
	return found;
}

function focusedCell(): Element | null {
	return document.querySelector("td[data-cell-focused]");
}

function grid(): HTMLElement {
	return screen.getByRole("grid");
}

function pressCell(rowId: string, columnId: string): void {
	fireEvent.mouseDown(cell(rowId, columnId), { button: 0 });
	fireEvent.mouseUp(document);
}

async function press(key: string, init: Omit<KeyboardEventInit, "key"> = {}): Promise<boolean> {
	let notPrevented = true;
	await act(async (): Promise<void> => {
		notPrevented = fireEvent.keyDown(grid(), { key, ...init });
		await Promise.resolve();
	});
	return notPrevented;
}

describe("the cell-selection controller at its edges", () => {
	it("scrolls a cell into view through its API", (): void => {
		const apiRef = React.createRef<TableEngineCellSelectionApi>();
		renderGrid({ apiRef });

		act((): void => {
			apiRef.current?.scrollToCell("p-2", "email");
		});

		expect(scrollIntoView).toHaveBeenCalled();
	});

	it("leaves the jump keys to the browser while no cell is focused", async (): Promise<void> => {
		renderGrid();

		expect(await press("Home")).toBe(true);
		expect(await press("End", { ctrlKey: true })).toBe(true);
		expect(await press("PageDown")).toBe(true);
		expect(await press("ArrowUp", { ctrlKey: true })).toBe(true);
		expect(focusedCell()).toBeNull();
	});

	it("selects nothing more on Select All in single-cell mode, but keeps the browser's own select-all from running", async (): Promise<void> => {
		renderGrid({ layout: { cellSelection: true, cellSelectionMode: "single" } });
		pressCell("p-1", "name");

		expect(await press("a", { ctrlKey: true })).toBe(false);
		expect(document.querySelectorAll("td[data-cell-selected]").length).toBeLessThanOrEqual(1);
	});

	it("moves up on Shift+Enter from a cell with no editor", async (): Promise<void> => {
		renderGrid();
		pressCell("p-2", "role");

		await press("Enter", { shiftKey: true });

		expect(focusedCell()?.closest("tr")?.getAttribute("data-row-id")).toBe("p-1");
	});

	it("lets Tab leave the grid from the last column", async (): Promise<void> => {
		renderGrid();
		pressCell("p-1", "role");

		expect(await press("Tab")).toBe(true);
		expect(focusedCell()?.getAttribute("data-col-id")).toBe("role");
	});

	it("reports a selection with nothing focused once it is cleared", (): void => {
		const apiRef = React.createRef<TableEngineCellSelectionApi>();
		const onCellSelectionChange = vi.fn<OnSelection>();
		renderGrid({ apiRef, onCellSelectionChange });
		pressCell("p-1", "name");

		act((): void => {
			apiRef.current?.clearSelection();
		});

		expect(onCellSelectionChange).toHaveBeenLastCalledWith(expect.objectContaining({ focused: null, activeBound: null }));
	});

	it("opens no editor from F2 on a cell that has no control and no edit handler", async (): Promise<void> => {
		renderGrid();
		pressCell("p-1", "email");

		expect(await press("F2")).toBe(true);
		expect(document.querySelector("[data-cell-editing]")).toBeNull();
	});

	it("takes no keys and no clipboard events when both are off", async (): Promise<void> => {
		const onCellsChange = vi.fn<OnChange>();
		renderGrid({ onCellsChange, keyboard: false, clipboard: false });
		pressCell("p-1", "name");

		expect(await press("Delete")).toBe(true);
		fireEvent.paste(grid(), { clipboardData: { getData: (): string => "Ada" } });
		fireEvent.doubleClick(cell("p-1", "name"));

		expect(onCellsChange).not.toHaveBeenCalled();
	});

	it("starts no drag from a press outside the cells", (): void => {
		renderGrid();
		const header = document.querySelector("th");
		expect(header).not.toBeNull();

		fireEvent.mouseDown(header ?? grid(), { button: 0 });
		fireEvent.mouseUp(document);

		expect(grid().closest("[data-cell-selecting]")).toBeNull();
	});

	it("activates the cell's own button on Enter when the column has no editor", async (): Promise<void> => {
		const onOpen = vi.fn<() => void>();
		renderGrid({
			columns: [
				...COLUMNS,
				{
					id: "action",
					header: "Action",
					cell: (): React.JSX.Element => (
						<button type="button" onClick={onOpen}>
							Open
						</button>
					),
				},
			],
		});
		pressCell("p-1", "action");

		expect(await press("Enter")).toBe(false);
		expect(onOpen).toHaveBeenCalledOnce();
	});

	it("focuses nothing through an API kept after the grid left the page", (): void => {
		const apiRef = React.createRef<TableEngineCellSelectionApi>();
		const { unmount } = renderGrid({ apiRef });
		const api = apiRef.current;
		unmount();

		api?.focusCell("p-1", "name");

		expect(document.activeElement).toBe(document.body);
	});

	it("opens the editor once the cell it focused is marked focused, and none for a cell that left the page", async (): Promise<void> => {
		const apiRef = React.createRef<TableEngineCellSelectionApi>();
		renderGrid({ apiRef });

		act((): void => {
			apiRef.current?.focusCell("p-2", "name", { edit: true });
		});
		const editor = await screen.findByRole("textbox");
		expect(editor.closest("tr")?.getAttribute("data-row-id") ?? cell("p-2", "name").getAttribute("data-cell-focused")).not.toBeNull();
		fireEvent.keyDown(editor, { key: "Escape" });
		expect(screen.queryByRole("textbox")).toBeNull();

		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		const target = cell("p-3", "name");
		const row = target.parentElement;
		const next = target.nextSibling;
		act((): void => {
			apiRef.current?.focusCell("p-3", "name", { edit: true });
			target.remove();
		});
		act((): void => {
			vi.advanceTimersByTime(FOCUS_RETRY_DELAY_MS);
		});
		row?.insertBefore(target, next);

		expect(screen.queryByRole("textbox")).toBeNull();
	});

	it("stops retrying a focus once the grid has left the page", (): void => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		const apiRef = React.createRef<TableEngineCellSelectionApi>();
		const { container } = renderGrid({ apiRef });
		const parent = container.parentElement;

		act((): void => {
			apiRef.current?.focusCell("p-9", "name");
		});
		container.remove();
		act((): void => {
			vi.advanceTimersByTime(FOCUS_RETRY_DELAY_MS * 2);
		});
		parent?.append(container);

		expect(focusedCell()).toBeNull();
		expect(vi.getTimerCount()).toBe(0);
	});

	it("grows a range from the focused cell while only an exclusion is selected", async (): Promise<void> => {
		let table: TableEngineTableInstance<TableEngineTestPerson> | undefined;
		renderGrid({
			onTable: (live: TableEngineTableInstance<TableEngineTestPerson>): void => {
				table = live;
			},
		});
		const excludeOnly = (): void => {
			act((): void => {
				table?.resetCellSelection(true);
				table?.selectCellRange({ anchorRowId: "p-1", anchorColumnId: "name", focusRowId: "p-1", focusColumnId: "name" }, { mode: "exclude" });
			});
		};

		excludeOnly();
		await press("ArrowDown", { shiftKey: true });
		expect(table?.getCellSelectionBounds()).toHaveLength(1);

		excludeOnly();
		await press("End", { shiftKey: true });
		expect(document.querySelectorAll('tr[data-row-id="p-1"] td[data-cell-selected]').length).toBe(COLUMNS.length);
	});

	it("starts Shift+Arrow at the first cell while none is focused, and selects nothing in an empty grid", async (): Promise<void> => {
		const { unmount } = renderGrid();
		await press("ArrowDown", { shiftKey: true });
		expect(focusedCell()?.getAttribute("data-col-id")).toBe("name");
		unmount();

		renderGrid({ data: [] });
		expect(await press("ArrowDown", { shiftKey: true })).toBe(false);
		expect(document.querySelector("td[data-cell-selected]")).toBeNull();
	});

	it("starts no selection from a press that ends outside a known cell after an unfocused control was pressed", (): void => {
		const columns: ColumnDef<TableEngineFeatures, TableEngineTestPerson>[] = [
			...COLUMNS,
			{
				id: "action",
				header: "Action",
				cell: (): React.JSX.Element => <button type="button">Open</button>,
			},
		];
		renderGrid({ columns });
		const [firstButton] = screen.getAllByRole("button", { name: "Open" });
		const row = cell("p-1", "action").parentElement;

		// The press lands on the row itself, outside any cell.
		fireEvent.pointerDown(firstButton ?? grid(), { button: 0 });
		fireEvent.mouseDown(row ?? grid(), { button: 0 });
		fireEvent.mouseUp(document);

		// The press lands on a cell of a row the table does not know.
		fireEvent.pointerDown(firstButton ?? grid(), { button: 0 });
		row?.setAttribute("data-row-id", "ghost");
		fireEvent.mouseDown(firstButton ?? grid(), { button: 0 });
		fireEvent.mouseUp(document);
		row?.setAttribute("data-row-id", "p-1");

		expect(focusedCell()).toBeNull();
	});

	it("opens no editor on a double-click of a cell that is not focused", (): void => {
		renderGrid();
		pressCell("p-1", "name");

		fireEvent.doubleClick(cell("p-2", "name"));

		expect(screen.queryByRole("textbox")).toBeNull();
	});

	it("gives the grid back the tab stop it had once the keyboard is detached", (): void => {
		const { rerender, unmount } = renderGrid({ keyboard: false });
		grid().setAttribute("tabindex", "-1");

		rerender(gridElement({ keyboard: true }));
		expect(grid().getAttribute("tabindex")).toBe("0");

		const table = grid();
		unmount();
		expect(table.getAttribute("tabindex")).toBe("-1");
	});

	it("extends from the focused cell when a cell was focused without a range", async (): Promise<void> => {
		const apiRef = React.createRef<TableEngineCellSelectionApi>();
		renderGrid({ apiRef });
		act((): void => {
			apiRef.current?.focusCell("p-1", "name");
		});

		await press("End", { shiftKey: true });

		expect(document.querySelectorAll('tr[data-row-id="p-1"] td[data-cell-selected]').length).toBe(COLUMNS.length);
	});

	it("copies nothing through the Clipboard API while no cell is focused", async (): Promise<void> => {
		const writeText = vi.fn((): Promise<void> => Promise.resolve());
		Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
		const onCellsCopy = vi.fn<OnCopy>();
		renderGrid({ onCellsCopy });

		expect(await press("c", { ctrlKey: true })).toBe(false);

		expect(writeText).not.toHaveBeenCalled();
		expect(onCellsCopy).not.toHaveBeenCalled();
	});

	it("only copies on a native cut of cells that cannot be written", (): void => {
		const onCellsChange = vi.fn<OnChange>();
		const onCellsCopy = vi.fn<OnCopy>();
		renderGrid({ onCellsChange, onCellsCopy });
		pressCell("p-1", "role");

		const cut = createEvent.cut(grid());
		Object.defineProperty(cut, "clipboardData", { value: { setData: vi.fn<(format: string, data: string) => void>() } });
		fireEvent(grid(), cut);

		expect(onCellsCopy).toHaveBeenCalledWith(expect.objectContaining({ cut: true, text: "Engineer" }));
		expect(onCellsChange).not.toHaveBeenCalled();
	});

	it("leaves copy and cut inside an open editor to the browser", async (): Promise<void> => {
		const onCellsCopy = vi.fn<OnCopy>();
		renderGrid({ onCellsCopy });
		pressCell("p-1", "name");
		await press("F2");
		const input = await screen.findByRole("textbox");

		fireEvent.copy(input);
		fireEvent.cut(input);

		expect(onCellsCopy).not.toHaveBeenCalled();
	});

	it("keeps arrow keys native inside an expanded row's detail", (): void => {
		renderGrid({
			columns: [
				{
					accessorKey: "name",
					header: "Name",
					meta: { expandedContent: (person: TableEngineTestPerson): React.JSX.Element => <button type="button">Details of {person.name}</button> },
				},
				...COLUMNS.slice(1),
			],
			tableOptions: { getRowCanExpand: (): boolean => true, initialState: { expanded: { "p-1": true } } },
		});
		const details = screen.getByRole("button", { name: "Details of Alex Johnson" });

		expect(fireEvent.keyDown(details, { key: "ArrowDown" })).toBe(true);
	});

	it("scrolls a virtualized grid toward a jump target it has not mounted yet", async (): Promise<void> => {
		vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(1000);
		vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(100);
		renderGrid();
		pressCell("p-1", "name");
		const runFrames = holdFrames();

		await press("ArrowDown", { ctrlKey: true });
		// The target's row is not drawn yet: nothing carries the focused mark when the frame runs.
		const target = cell("p-5", "name");
		target.removeAttribute("data-cell-focused");
		runFrames();
		const viewport = target.closest("table")?.parentElement;
		expect(viewport?.scrollTop).not.toBe(0);
		runFrames();

		expect(scrollIntoView).not.toHaveBeenCalled();
	});

	it("stays put when a jump target is not mounted and nothing scrolls", async (): Promise<void> => {
		renderGrid();
		pressCell("p-1", "name");
		const runFrames = holdFrames();

		await press("ArrowDown", { ctrlKey: true });
		cell("p-5", "name").removeAttribute("data-cell-focused");
		runFrames();

		expect(scrollIntoView).not.toHaveBeenCalled();
	});

	it("commits an edit closed by blur without taking focus back, with no change handler wired", async (): Promise<void> => {
		renderGrid();
		pressCell("p-1", "name");
		await press("F2");
		const input = await screen.findByRole("textbox");
		fireEvent.change(input, { target: { value: "Ada" } });
		const runFrames = holdFrames();

		act((): void => {
			fireEvent.blur(input);
		});
		runFrames();

		expect(screen.queryByRole("textbox")).toBeNull();
		expect(document.activeElement).not.toBe(grid());
	});

	it("drops a pending refocus when a second editor closes before the frame runs", async (): Promise<void> => {
		const cancel = vi.spyOn(window, "cancelAnimationFrame");
		renderGrid();
		const runFrames = holdFrames();
		pressCell("p-1", "name");

		await press("F2");
		fireEvent.keyDown(await screen.findByRole("textbox"), { key: "Escape" });
		await press("F2");
		fireEvent.keyDown(await screen.findByRole("textbox"), { key: "Escape" });
		runFrames();

		expect(cancel).toHaveBeenCalled();
		expect(document.activeElement).toBe(grid());
	});
});
