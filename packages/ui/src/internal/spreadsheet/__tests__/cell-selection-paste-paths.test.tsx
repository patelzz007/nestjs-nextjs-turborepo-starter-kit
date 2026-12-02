// @vitest-environment jsdom
// Paste's quieter paths. A paste into a text field inside the grid is the field's own. A paste with nothing selected
// has nowhere to land and is left to the browser. In single-cell mode a block paste writes its cells but keeps the
// selection on the focused cell instead of selecting the pasted region.
import type { ColumnDef } from "@tanstack/react-table";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TableEngineCellSelection } from "../cell-selection";
import { TableEngineContainer, type TableEngineCellsChangeDetails, type TableEngineFeatures, type TableEngineTableLayout } from "../../table-engine/table-engine";
import { TableEngineTable } from "../../table-engine/table-engine-table";
import { TableEngineResizeObserverStub, TableEngineTestHarness, type TableEngineTestPerson } from "../../table-engine/testing/table-engine-test-harness";

type OnChange = (details: TableEngineCellsChangeDetails<TableEngineTestPerson>) => void;

const COLUMNS: ColumnDef<TableEngineFeatures, TableEngineTestPerson>[] = [
	{ accessorKey: "name", header: "Name", meta: { cellEdit: { control: "text" } } },
	{ accessorKey: "role", header: "Role", meta: { cellEdit: { control: "text" } } },
];

const RANGE: TableEngineTableLayout = { cellSelection: true };
const SINGLE: TableEngineTableLayout = { cellSelection: true, cellSelectionMode: "single" };
const BLOCK = "Ada\tPilot\nBea\tCook";

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", TableEngineResizeObserverStub);
	Element.prototype.scrollIntoView = vi.fn();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

function renderGrid(tableLayout: TableEngineTableLayout, onCellsChange: OnChange): void {
	render(
		<TableEngineTestHarness columns={COLUMNS} tableLayout={tableLayout} onCellsChange={onCellsChange}>
			{(): React.ReactNode => (
				<TableEngineContainer>
					<TableEngineTable />
					<TableEngineCellSelection />
				</TableEngineContainer>
			)}
		</TableEngineTestHarness>,
	);
}

function grid(): HTMLElement {
	return screen.getByRole("grid");
}

function cell(rowId: string, columnId: string): HTMLElement {
	const found = document.querySelector<HTMLElement>(`tbody tr[data-row-id="${rowId}"] td[data-col-id="${columnId}"]`);
	if (found === null) {
		throw new Error(`no cell ${rowId}/${columnId}`);
	}
	return found;
}

function press(rowId: string, columnId: string): void {
	fireEvent.mouseDown(cell(rowId, columnId), { button: 0 });
	fireEvent.mouseUp(document);
}

function paste(target: Element, text: string): Event {
	const event = new Event("paste", { bubbles: true, cancelable: true });
	Object.defineProperty(event, "clipboardData", { value: { getData: (): string => text } });
	target.dispatchEvent(event);
	return event;
}

function selectedCount(): number {
	return document.querySelectorAll('td[aria-selected="true"]').length;
}

describe("cell selection paste paths", () => {
	it("leaves a paste into a text field inside the grid to the field", (): void => {
		const onCellsChange = vi.fn<OnChange>();
		renderGrid(RANGE, onCellsChange);
		press("p-1", "name");
		const field = document.createElement("input");
		cell("p-1", "name").append(field);

		expect(paste(field, BLOCK).defaultPrevented).toBe(false);
		expect(onCellsChange).not.toHaveBeenCalled();
	});

	it("writes nothing with nothing selected", (): void => {
		const onCellsChange = vi.fn<OnChange>();
		renderGrid(RANGE, onCellsChange);

		paste(grid(), BLOCK);
		expect(onCellsChange).not.toHaveBeenCalled();
	});

	it("writes a block in single-cell mode but keeps the selection on the focused cell", (): void => {
		const onCellsChange = vi.fn<OnChange>();
		renderGrid(SINGLE, onCellsChange);
		press("p-1", "name");

		expect(paste(grid(), BLOCK).defaultPrevented).toBe(true);
		expect(onCellsChange.mock.lastCall?.at(0)?.changes).toHaveLength(4);
		expect(selectedCount()).toBeLessThanOrEqual(1);
	});
});
