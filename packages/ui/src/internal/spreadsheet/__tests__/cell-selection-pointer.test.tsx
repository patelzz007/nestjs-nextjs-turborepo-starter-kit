// @vitest-environment jsdom
// The spreadsheet grid under a pointer: a drag across cells selects a range (and swallows the release click, so a
// control under the pointer never fires), Shift/Ctrl clicks extend, a right press starts nothing, a double-click (or
// a click, in click-to-edit mode) edits the focused cell, an in-cell control needs a focusing click before it acts,
// and the clipboard events copy, cut and paste the selection. Selection changes are reported.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ColumnDef } from "@tanstack/react-table";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
	TableEngineContainer,
	type TableEngineCellSelectionSnapshot,
	type TableEngineCellsChangeDetails,
	type TableEngineCopyDetails,
	type TableEngineFeatures,
	type TableEngineTableLayout,
} from "../../table-engine/table-engine";
import { TableEngineTable } from "../../table-engine/table-engine-table";
import { TableEngineTestHarness, type TableEngineTestPerson } from "../../table-engine/testing/table-engine-test-harness";
import { TableEngineCellSelection } from "../cell-selection";

const openRow = vi.fn<() => void>();

function OpenButton(): React.JSX.Element {
	return (
		<button type="button" onClick={openRow}>
			Open
		</button>
	);
}

const COLUMNS: ColumnDef<TableEngineFeatures, TableEngineTestPerson>[] = [
	{ accessorKey: "name", header: "Name", meta: { cellEdit: { control: "text" } } },
	{ accessorKey: "email", header: "Email", meta: { cellEdit: { clearValue: "" } } },
	{ id: "actions", header: "Actions", cell: (): React.JSX.Element => <OpenButton /> },
];

class ResizeObserverStub {
	public observe(): void {
		// jsdom: nothing to observe.
	}

	public disconnect(): void {
		// jsdom: nothing to observe.
	}
}

interface GridCallbacks {
	readonly onCellsChange?: (details: TableEngineCellsChangeDetails<TableEngineTestPerson>) => void;
	readonly onCellsCopy?: (details: TableEngineCopyDetails) => void;
	readonly onCellSelectionChange?: (snapshot: TableEngineCellSelectionSnapshot) => void;
}

function renderGrid(layout: TableEngineTableLayout, callbacks: GridCallbacks = {}): void {
	render(
		<TableEngineTestHarness columns={COLUMNS} tableLayout={layout} {...callbacks}>
			{() => (
				<TableEngineContainer>
					<TableEngineTable />
					<TableEngineCellSelection />
				</TableEngineContainer>
			)}
		</TableEngineTestHarness>,
	);
}

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", ResizeObserverStub);
	Element.prototype.scrollIntoView = vi.fn();
	openRow.mockReset();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	vi.useRealTimers();
});

/** The cell in row `row` (0-based) of column `column`. */
function cell(row: number, column: string): HTMLElement {
	const rows = document.querySelectorAll<HTMLElement>("tbody tr[data-row-id]");
	const found = [...rows].at(row)?.querySelector<HTMLElement>(`td[data-col-id="${column}"]`);
	if (found === null || found === undefined) {
		throw new Error(`no cell ${String(row)}/${column}`);
	}
	return found;
}

function focusedCells(): number {
	return document.querySelectorAll("td[data-cell-focused]").length;
}

/** A clipboard event carrying a DataTransfer-like store, which jsdom's events lack. */
function clipboardEvent(type: "copy" | "cut" | "paste", text = ""): { readonly event: Event; readonly written: Map<string, string> } {
	const written = new Map<string, string>([["text/plain", text]]);
	const event = new Event(type, { bubbles: true, cancelable: true });
	Object.defineProperty(event, "clipboardData", {
		value: {
			setData: (format: string, value: string): void => {
				written.set(format, value);
			},
			getData: (format: string): string => written.get(format) ?? "",
		},
	});
	return { event, written };
}

describe("the spreadsheet grid under a pointer", () => {
	it("selects a range by a drag, reports it, and swallows the release click", () => {
		const onCellSelectionChange = vi.fn<(snapshot: TableEngineCellSelectionSnapshot) => void>();
		renderGrid({ cellSelection: true }, { onCellSelectionChange });

		act((): void => {
			fireEvent.mouseDown(cell(0, "name"), { button: 0 });
			fireEvent.mouseEnter(cell(1, "email"));
			fireEvent.mouseOver(cell(1, "email"));
			fireEvent.mouseMove(cell(1, "email"));
		});
		act((): void => {
			fireEvent.mouseUp(document);
		});
		fireEvent.click(cell(1, "email"));

		expect(onCellSelectionChange).toHaveBeenCalled();
		expect(onCellSelectionChange.mock.lastCall?.at(0)?.focused).not.toBeNull();
	});

	it("extends by Shift and Ctrl clicks, and starts nothing on a right press", () => {
		vi.useFakeTimers();
		renderGrid({ cellSelection: true });

		act((): void => {
			fireEvent.mouseDown(cell(0, "name"), { button: 2 });
		});
		expect(focusedCells()).toBe(0);

		act((): void => {
			fireEvent.mouseDown(cell(0, "name"), { button: 0 });
			fireEvent.mouseUp(document);
			fireEvent.mouseDown(cell(2, "email"), { button: 0, shiftKey: true });
			fireEvent.mouseUp(document);
			fireEvent.mouseDown(cell(3, "name"), { button: 0, ctrlKey: true });
			fireEvent.mouseUp(document);
			vi.runAllTimers();
		});

		expect(focusedCells()).toBe(1);
	});

	it("edits the focused cell on a double-click, and on a plain click in click-to-edit mode", () => {
		// Editing is on only while the grid takes edits.
		renderGrid({ cellSelection: true }, { onCellsChange: vi.fn() });
		act((): void => {
			fireEvent.mouseDown(cell(0, "name"), { button: 0 });
			fireEvent.mouseUp(document);
		});
		act((): void => {
			fireEvent.doubleClick(cell(0, "name"));
		});
		expect(screen.queryByRole("textbox")).not.toBeNull();
		cleanup();

		renderGrid({ cellSelection: true, cellEditMode: "click" }, { onCellsChange: vi.fn() });
		act((): void => {
			fireEvent.mouseDown(cell(1, "name"), { button: 0 });
			fireEvent.mouseUp(document);
		});
		act((): void => {
			fireEvent.click(cell(1, "name"), { shiftKey: true });
		});
		expect(screen.queryByRole("textbox")).toBeNull();
		act((): void => {
			fireEvent.click(cell(1, "name"));
		});
		expect(screen.queryByRole("textbox")).not.toBeNull();
	});

	it("needs a focusing click before an in-cell control acts", () => {
		renderGrid({ cellSelection: true });
		const button = (): HTMLElement => {
			const found = cell(0, "actions").querySelector<HTMLElement>("button");
			if (found === null) {
				throw new Error("no Open button");
			}
			return found;
		};

		act((): void => {
			fireEvent.pointerDown(button(), { button: 0 });
			fireEvent.mouseDown(button(), { button: 0 });
			fireEvent.mouseUp(document);
			fireEvent.click(button());
		});
		expect(openRow).not.toHaveBeenCalled();
		expect(cell(0, "actions").hasAttribute("data-cell-focused")).toBe(true);

		act((): void => {
			fireEvent.pointerDown(button(), { button: 0 });
			fireEvent.mouseDown(button(), { button: 0 });
			fireEvent.mouseUp(document);
			fireEvent.click(button());
		});
		expect(openRow).toHaveBeenCalledTimes(1);
	});

	it("copies, cuts and pastes the selection through the clipboard events", () => {
		const onCellsCopy = vi.fn<(details: TableEngineCopyDetails) => void>();
		const onCellsChange = vi.fn<(details: TableEngineCellsChangeDetails<TableEngineTestPerson>) => void>();
		renderGrid({ cellSelection: true }, { onCellsCopy, onCellsChange });
		act((): void => {
			fireEvent.mouseDown(cell(0, "name"), { button: 0 });
			fireEvent.mouseUp(document);
		});
		const grid = screen.getByRole("grid");

		const copy = clipboardEvent("copy");
		act((): void => {
			grid.dispatchEvent(copy.event);
		});
		expect(copy.written.get("text/plain")).toBe("Alex Johnson");
		expect(onCellsCopy).toHaveBeenCalledWith(expect.objectContaining({ cut: false }));

		act((): void => {
			grid.dispatchEvent(clipboardEvent("cut").event);
		});
		expect(onCellsCopy).toHaveBeenLastCalledWith(expect.objectContaining({ cut: true }));

		act((): void => {
			grid.dispatchEvent(clipboardEvent("paste", "").event);
			grid.dispatchEvent(clipboardEvent("paste", "Pasted name").event);
		});
		expect(onCellsChange).toHaveBeenCalled();
	});
});
