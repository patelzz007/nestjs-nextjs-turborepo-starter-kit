// @vitest-environment jsdom
// The two-step control gesture's exits and the paste's quieter paths. A control in an opted-out column, inside a
// `data-cell-interactive` widget, or a checkbox acts on its first click. In single-selection mode the first click on an
// unfocused control focuses that cell. A paste into an editor, without clipboard data, or with nothing focused changes
// nothing; in single mode a paste writes the cells and keeps the one focused cell.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ColumnDef } from "@tanstack/react-table";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TableEngineCellSelection } from "../cell-selection";
import { TableEngineContainer, type TableEngineCellsChangeDetails, type TableEngineFeatures, type TableEngineTableLayout } from "../../table-engine/table-engine";
import { TableEngineTable } from "../../table-engine/table-engine-table";
import { TableEngineResizeObserverStub, TableEngineTestHarness, type TableEngineTestPerson } from "../../table-engine/testing/table-engine-test-harness";

const openRow = vi.fn<() => void>();
const openLocked = vi.fn<() => void>();
const openWidget = vi.fn<() => void>();
const pick = vi.fn<() => void>();

function OpenButton(): React.JSX.Element {
	return (
		<button type="button" onClick={openRow}>
			Open
		</button>
	);
}

function LockedButton(): React.JSX.Element {
	return (
		<button type="button" onClick={openLocked}>
			Locked
		</button>
	);
}

function Widget(): React.JSX.Element {
	return (
		<div data-cell-interactive>
			<button type="button" onClick={openWidget}>
				Widget
			</button>
		</div>
	);
}

function Pick(): React.JSX.Element {
	return <span role="checkbox" aria-checked="false" aria-label="Pick" tabIndex={-1} onClick={pick} onKeyDown={pick} />;
}

function NoteInput(): React.JSX.Element {
	return <input aria-label="Note" />;
}

const COLUMNS: ColumnDef<TableEngineFeatures, TableEngineTestPerson>[] = [
	{ accessorKey: "name", header: "Name", meta: { cellEdit: { control: "text" } } },
	{ accessorKey: "email", header: "Email", meta: { cellEdit: { clearValue: "" } } },
	{ id: "actions", header: "Actions", cell: OpenButton },
	{ id: "locked", header: "Locked", enableCellSelection: false, cell: LockedButton },
	{ id: "widget", header: "Widget", cell: Widget },
	{ id: "pick", header: "Pick", cell: Pick },
	{ id: "note", header: "Note", cell: NoteInput },
];

const RANGE: TableEngineTableLayout = { cellSelection: true };
const SINGLE: TableEngineTableLayout = { cellSelection: true, cellSelectionMode: "single" };

type OnChange = (details: TableEngineCellsChangeDetails<TableEngineTestPerson>) => void;

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", TableEngineResizeObserverStub);
	Element.prototype.scrollIntoView = vi.fn();
	for (const spy of [openRow, openLocked, openWidget, pick]) {
		spy.mockReset();
	}
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

function renderGrid(layout: TableEngineTableLayout, onCellsChange?: OnChange): void {
	render(
		<TableEngineTestHarness columns={COLUMNS} tableLayout={layout} {...(onCellsChange === undefined ? {} : { onCellsChange })}>
			<TableEngineContainer>
				<TableEngineTable />
				<TableEngineCellSelection />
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

function inside(rowId: string, columnId: string, selector: string): HTMLElement {
	const found = cell(rowId, columnId).querySelector<HTMLElement>(selector);
	if (found === null) {
		throw new Error(`nothing matches ${selector} in ${rowId} / ${columnId}`);
	}
	return found;
}

function clickControl(target: HTMLElement): void {
	act((): void => {
		fireEvent.pointerDown(target, { button: 0 });
		fireEvent.mouseDown(target, { button: 0 });
		fireEvent.mouseUp(document);
		fireEvent.click(target);
	});
}

function pasteOn(target: HTMLElement, text?: string): Event {
	const event = new Event("paste", { bubbles: true, cancelable: true });
	if (text !== undefined) {
		Object.defineProperty(event, "clipboardData", { value: { getData: (): string => text } });
	}
	act((): void => {
		target.dispatchEvent(event);
	});
	return event;
}

function grid(): HTMLElement {
	return screen.getByRole("grid");
}

describe("controls that act on the first click", () => {
	it("leaves an opted-out column's control, an interactive widget and a checkbox alone", (): void => {
		renderGrid(RANGE);

		clickControl(inside("p-1", "locked", "button"));
		clickControl(inside("p-1", "widget", "button"));
		clickControl(inside("p-1", "pick", '[role="checkbox"]'));

		expect(openLocked).toHaveBeenCalledTimes(1);
		expect(openWidget).toHaveBeenCalledTimes(1);
		expect(pick).toHaveBeenCalledTimes(1);
	});

	it("only focuses the cell on the first click in single-selection mode", (): void => {
		renderGrid(SINGLE);

		clickControl(inside("p-2", "actions", "button"));

		expect(openRow).not.toHaveBeenCalled();
		expect(cell("p-2", "actions").hasAttribute("data-cell-focused")).toBe(true);
		expect(document.querySelectorAll("td[data-cell-focused]")).toHaveLength(1);
	});
});

describe("paste edges", () => {
	it("changes nothing for a paste into an editor, without clipboard data, or with nothing focused", (): void => {
		const onCellsChange = vi.fn<OnChange>();
		renderGrid(RANGE, onCellsChange);

		expect(pasteOn(inside("p-1", "note", "input"), "Ada").defaultPrevented).toBe(false);
		expect(pasteOn(grid()).defaultPrevented).toBe(false);
		expect(pasteOn(grid(), "Ada").defaultPrevented).toBe(true);
		expect(onCellsChange).not.toHaveBeenCalled();
	});

	it("writes the cells in single mode and keeps the one focused cell", (): void => {
		const onCellsChange = vi.fn<OnChange>();
		renderGrid(SINGLE, onCellsChange);
		act((): void => {
			fireEvent.mouseDown(cell("p-1", "name"), { button: 0 });
			fireEvent.mouseUp(document);
		});

		pasteOn(grid(), "Ada\tada@example.com\nBo\tbo@example.com");

		expect(onCellsChange).toHaveBeenCalledTimes(1);
		expect(cell("p-1", "name").hasAttribute("data-cell-focused")).toBe(true);
		expect(document.querySelectorAll("td[data-cell-focused]")).toHaveLength(1);
	});
});
