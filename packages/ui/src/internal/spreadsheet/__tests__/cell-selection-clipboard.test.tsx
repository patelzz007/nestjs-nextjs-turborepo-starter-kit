// @vitest-environment jsdom
// The cell-selection controller's clipboard and imperative paths. Ctrl+C writes both flavours through a ClipboardItem
// where one exists, reports nothing when the Clipboard API is missing or refuses; a native cut copies and clears the
// writable cells; a paste does nothing without a change handler, without text, or into an editor; a native copy
// with nothing selected is left to the browser; and focusCell retries for a row that is not drawn yet, gives up
// after its last attempt, and opens the editor when asked.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ColumnDef } from "@tanstack/react-table";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TableEngineCellSelection, type TableEngineCellSelectionApi } from "../cell-selection";
import { FOCUS_RETRY_ATTEMPTS, FOCUS_RETRY_DELAY_MS } from "../cell-selection-model";
import { TableEngineContainer, type TableEngineCellsChangeDetails, type TableEngineFeatures } from "../../table-engine/table-engine";
import { TableEngineTable } from "../../table-engine/table-engine-table";
import { TableEngineTestHarness, type TableEngineTestPerson } from "../../table-engine/testing/table-engine-test-harness";

const COLUMNS: ColumnDef<TableEngineFeatures, TableEngineTestPerson>[] = [
	{ accessorKey: "name", header: "Name", meta: { cellEdit: { control: "text", clearValue: "" } } },
	{ accessorKey: "email", header: "Email", meta: { cellEdit: { clearValue: "" } } },
	{ accessorKey: "role", header: "Role" },
];

type OnChange = (details: TableEngineCellsChangeDetails<TableEngineTestPerson>) => void;
type OnCopy = React.ComponentProps<typeof TableEngineTestHarness>["onCellsCopy"];

interface GridOptions {
	readonly onCellsChange?: OnChange;
	readonly onCellsCopy?: OnCopy;
	readonly apiRef?: React.Ref<TableEngineCellSelectionApi>;
}

class ResizeObserverStub {
	public observe(): void {
		// jsdom: nothing to observe.
	}

	public disconnect(): void {
		// jsdom: nothing to observe.
	}
}

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", ResizeObserverStub);
	Element.prototype.scrollIntoView = vi.fn();
});

afterEach((): void => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	Reflect.deleteProperty(navigator, "clipboard");
});

function renderGrid({ onCellsChange, onCellsCopy, apiRef }: GridOptions = {}): void {
	render(
		<TableEngineTestHarness
			columns={COLUMNS}
			tableLayout={{ cellSelection: true }}
			{...(onCellsChange === undefined ? {} : { onCellsChange })}
			{...(onCellsCopy === undefined ? {} : { onCellsCopy })}>
			<TableEngineContainer>
				<TableEngineTable />
				<TableEngineCellSelection {...(apiRef === undefined ? {} : { apiRef })} />
			</TableEngineContainer>
		</TableEngineTestHarness>,
	);
}

function cell(rowId: string, columnId: string): HTMLElement {
	const found = document.querySelector<HTMLElement>(`tr[data-row-id="${rowId}"] td[data-col-id="${columnId}"]`);
	if (found === null) {
		throw new Error(`no cell ${rowId} / ${columnId}`);
	}
	return found;
}

function pressCell(rowId: string, columnId: string, init: MouseEventInit = {}): void {
	fireEvent.mouseDown(cell(rowId, columnId), { button: 0, ...init });
	fireEvent.mouseUp(document);
}

function grid(): HTMLElement {
	return screen.getByRole("grid");
}

/** Stands in for the browser's ClipboardItem: holds the flavours it was given. */
class ClipboardItemStub {
	public constructor(public readonly items: Record<string, Blob>) {}
}

describe("cell selection clipboard", () => {
	it("writes both flavours through a ClipboardItem when the browser has one", async (): Promise<void> => {
		const write = vi.fn((): Promise<void> => Promise.resolve());
		Object.defineProperty(navigator, "clipboard", { configurable: true, value: { write } });
		vi.stubGlobal("ClipboardItem", ClipboardItemStub);
		const onCellsCopy = vi.fn<NonNullable<OnCopy>>();
		renderGrid({ onCellsCopy });

		pressCell("p-1", "name");
		fireEvent.keyDown(grid(), { key: "c", ctrlKey: true });

		await waitFor((): void => {
			expect(onCellsCopy).toHaveBeenCalledTimes(1);
		});
		expect(write).toHaveBeenCalledTimes(1);
	});

	it("reports no copy when the Clipboard API is missing, or refuses", async (): Promise<void> => {
		const onCellsCopy = vi.fn<NonNullable<OnCopy>>();
		renderGrid({ onCellsCopy });
		pressCell("p-1", "name");

		fireEvent.keyDown(grid(), { key: "c", ctrlKey: true });
		const writeText = vi.fn((): Promise<void> => Promise.reject(new Error("denied")));
		Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
		fireEvent.keyDown(grid(), { key: "c", metaKey: true });

		await waitFor((): void => {
			expect(writeText).toHaveBeenCalledTimes(1);
		});
		await act(async (): Promise<void> => {
			await Promise.resolve();
		});
		expect(onCellsCopy).not.toHaveBeenCalled();
	});

	it("copies and clears the writable cells on a native cut, and only copies without a change handler", (): void => {
		const onCellsChange = vi.fn<OnChange>();
		const onCellsCopy = vi.fn<NonNullable<OnCopy>>();
		renderGrid({ onCellsChange, onCellsCopy });
		pressCell("p-1", "name");
		pressCell("p-1", "role", { shiftKey: true });

		fireEvent.cut(grid(), { clipboardData: { setData: vi.fn() } });

		expect(onCellsCopy).toHaveBeenCalledWith(expect.objectContaining({ cut: true }));
		expect(onCellsChange.mock.lastCall?.at(0)).toMatchObject({ source: "cut" });
		cleanup();

		const copyOnly = vi.fn<NonNullable<OnCopy>>();
		renderGrid({ onCellsCopy: copyOnly });
		pressCell("p-1", "name");
		fireEvent.cut(grid(), { clipboardData: { setData: vi.fn() } });
		expect(copyOnly).toHaveBeenCalledTimes(1);
	});

	it("leaves a native copy with nothing selected to the browser", (): void => {
		const onCellsCopy = vi.fn<NonNullable<OnCopy>>();
		renderGrid({ onCellsCopy });

		fireEvent.copy(grid(), { clipboardData: { setData: vi.fn() } });

		expect(onCellsCopy).not.toHaveBeenCalled();
	});

	it("pastes nothing without a change handler or without text", (): void => {
		const onCellsChange = vi.fn<OnChange>();
		renderGrid({ onCellsChange });
		pressCell("p-1", "name");

		fireEvent.paste(grid(), { clipboardData: { getData: (): string => "" } });
		expect(onCellsChange).not.toHaveBeenCalled();
		cleanup();

		renderGrid();
		pressCell("p-1", "name");
		const paste = new Event("paste", { bubbles: true, cancelable: true });
		Object.defineProperty(paste, "clipboardData", { value: { getData: (): string => "Ada" } });
		grid().dispatchEvent(paste);
		expect(paste.defaultPrevented).toBe(false);
	});
});

describe("cell selection focusCell", () => {
	it("gives up on a row it never finds, and opens the editor when asked to", (): void => {
		vi.useFakeTimers();
		const apiRef = React.createRef<TableEngineCellSelectionApi>();
		renderGrid({ apiRef, onCellsChange: vi.fn<OnChange>() });

		act((): void => {
			apiRef.current?.focusCell("p-404", "name");
			vi.advanceTimersByTime(FOCUS_RETRY_DELAY_MS * (FOCUS_RETRY_ATTEMPTS + 2));
		});
		expect(document.querySelector("td[data-cell-focused]")).toBeNull();

		// The focus lands on the next render; the edit retries on a timer until the cell shows it.
		act((): void => {
			apiRef.current?.focusCell("p-2", "name", { edit: true });
		});
		act((): void => {
			vi.advanceTimersByTime(FOCUS_RETRY_DELAY_MS * 2);
		});
		expect(cell("p-2", "name").hasAttribute("data-cell-focused")).toBe(true);
		// An edit session is open on the grid (its editor box is placed on a later frame).
		expect(document.querySelector("[data-cell-editing]")).not.toBeNull();
	});
});
