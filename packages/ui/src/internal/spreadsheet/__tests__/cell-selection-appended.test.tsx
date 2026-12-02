// @vitest-environment jsdom
// The rows a consumer appends under the grid (a draft row, an add-row button) are part of its keyboard path:
// ArrowDown on the last data row steps into them, ArrowDown and ArrowUp move between them, ArrowUp from the first goes
// back to the cell focused last, and any other key there stays native. Escape on a control inside a cell hands focus
// back to the grid; a key the consumer already handled is left alone.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ColumnDef } from "@tanstack/react-table";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TableEngineContainer, type TableEngineFeatures, type TableEngineTableLayout } from "../../table-engine/table-engine";
import { TableEngineTable } from "../../table-engine/table-engine-table";
import { TableEngineTestHarness, type TableEngineTestPerson } from "../../table-engine/testing/table-engine-test-harness";
import { TableEngineCellSelection } from "../cell-selection";

const COLUMNS: ColumnDef<TableEngineFeatures, TableEngineTestPerson>[] = [
	{ accessorKey: "name", header: "Name" },
	{ id: "action", header: "Action", cell: (): React.ReactNode => <button type="button">Open</button> },
];

const SELECTION_LAYOUT: TableEngineTableLayout = { cellSelection: true };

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
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const APPENDED = (
	<>
		<tr>
			<td>
				<button type="button">Draft one</button>
			</td>
		</tr>
		<tr>
			<td>
				<button type="button">Draft two</button>
			</td>
		</tr>
	</>
);

function renderGrid(): void {
	render(
		<TableEngineTestHarness columns={COLUMNS} tableLayout={SELECTION_LAYOUT} appendRow={APPENDED}>
			{() => (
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

function press(target: HTMLElement, key: string, init: Omit<KeyboardEventInit, "key"> = {}): KeyboardEvent {
	const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
	act((): void => {
		target.dispatchEvent(event);
	});
	return event;
}

function lastDataCell(): HTMLElement {
	const cells = document.querySelectorAll<HTMLElement>('tbody tr[data-row-id] td[data-col-id="name"]');
	const cell = cells.item(cells.length - 1);
	return cell;
}

describe("TableEngineCellSelection appended rows", () => {
	it("steps into the appended rows, between them, and back to the grid", (): void => {
		renderGrid();
		act((): void => {
			fireEvent.mouseDown(lastDataCell(), { button: 0 });
			fireEvent.mouseUp(document);
		});

		expect(press(grid(), "ArrowDown").defaultPrevented).toBe(true);
		const draftOne = screen.getByRole("button", { name: "Draft one" });
		expect(document.activeElement).toBe(draftOne);

		press(draftOne, "ArrowDown");
		const draftTwo = screen.getByRole("button", { name: "Draft two" });
		expect(document.activeElement).toBe(draftTwo);
		// Nothing below the last appended row: the key stays native.
		expect(press(draftTwo, "ArrowDown").defaultPrevented).toBe(false);
		// A key other than the arrows is native too.
		expect(press(draftTwo, "Enter").defaultPrevented).toBe(false);

		press(draftTwo, "ArrowUp");
		expect(document.activeElement).toBe(draftOne);
		press(draftOne, "ArrowUp");
		expect(document.activeElement).toBe(grid());
	});

	it("hands focus back to the grid on Escape from a control inside a cell, and leaves handled keys alone", (): void => {
		renderGrid();
		const [open] = screen.getAllByRole("button", { name: "Open" });
		if (open === undefined) {
			throw new Error("no in-cell control");
		}
		act((): void => {
			open.focus();
		});
		expect(press(open, "Escape").defaultPrevented).toBe(true);
		expect(document.activeElement).toBe(grid());

		// A key on an in-cell control other than Escape stays the control's.
		expect(press(open, "Enter").defaultPrevented).toBe(false);

		const handled = new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true });
		handled.preventDefault();
		act((): void => {
			grid().dispatchEvent(handled);
		});
		expect(document.activeElement).toBe(grid());
	});
});
