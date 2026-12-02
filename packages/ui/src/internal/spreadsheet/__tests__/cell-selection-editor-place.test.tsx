// @vitest-environment jsdom
// The in-cell editor stays open while its cell stays where it is. A change elsewhere in the body (a checkbox's tick
// animating out after a bulk action, a badge redrawn) leaves the edit alone, so what was typed is committed. A row
// change that moves the edited cell, or takes it away, cancels the edit instead of committing over the wrong cell.
// Regression: any change anywhere in the body used to cancel the editor, so an edit begun while a row checkbox's
// tick was still animating out after "Mark done" was thrown away (admin data-table example 29, a flaky test).
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ColumnDef } from "@tanstack/react-table";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TableEngineContainer, type TableEngineCellsChangeDetails, type TableEngineFeatures, type TableEngineTableLayout } from "../../table-engine/table-engine";
import { TableEngineTable } from "../../table-engine/table-engine-table";
import { TableEngineTestHarness, type TableEngineTestPerson } from "../../table-engine/testing/table-engine-test-harness";
import { TableEngineCellSelection } from "../cell-selection";

type OnCellsChange = (details: TableEngineCellsChangeDetails<TableEngineTestPerson>) => void;

const COLUMNS: ColumnDef<TableEngineFeatures, TableEngineTestPerson>[] = [
	{ accessorKey: "name", header: "Name", meta: { cellEdit: { control: "text" } } },
	{ accessorKey: "email", header: "Email", meta: { cellEdit: { control: "text" } } },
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

function renderGrid(onCellsChange: OnCellsChange): void {
	render(
		<TableEngineTestHarness columns={COLUMNS} tableLayout={SELECTION_LAYOUT} onCellsChange={onCellsChange}>
			{() => (
				<TableEngineContainer>
					<TableEngineTable />
					<TableEngineCellSelection />
				</TableEngineContainer>
			)}
		</TableEngineTestHarness>,
	);
}

function firstRowCell(columnId: string): HTMLElement {
	const found = document.querySelector<HTMLElement>(`tbody tr[data-row-id] td[data-col-id="${columnId}"]`);
	if (found === null) {
		throw new Error(`no ${columnId} cell`);
	}
	return found;
}

/** Focuses the first row's name cell and opens its editor with F2. */
async function openNameEditor(): Promise<HTMLElement> {
	act((): void => {
		fireEvent.mouseDown(firstRowCell("name"), { button: 0 });
		fireEvent.mouseUp(document);
	});
	await act(async (): Promise<void> => {
		screen.getByRole("grid").dispatchEvent(new KeyboardEvent("keydown", { key: "F2", bubbles: true, cancelable: true }));
		await Promise.resolve();
	});
	return screen.findByRole("textbox");
}

/** Runs `change` on the DOM and lets the editor's mutation observer and React answer it. */
async function mutateBody(change: () => void): Promise<void> {
	await act(async (): Promise<void> => {
		change();
		await Promise.resolve();
	});
}

describe("the in-cell editor and changes in the body", () => {
	it("keeps the edit through a change elsewhere in the body, and commits what was typed", async (): Promise<void> => {
		const onCellsChange = vi.fn<OnCellsChange>();
		renderGrid(onCellsChange);
		const editor = await openNameEditor();

		// A mark appearing and then leaving another cell: the edited cell has not moved.
		const mark = document.createElement("span");
		await mutateBody((): void => {
			firstRowCell("email").append(mark);
		});
		await mutateBody((): void => {
			mark.remove();
		});
		expect(editor.isConnected).toBe(true);

		act((): void => {
			fireEvent.change(editor, { target: { value: "Renamed" } });
		});
		await act(async (): Promise<void> => {
			fireEvent.keyDown(editor, { key: "Enter" });
			await Promise.resolve();
		});
		expect(onCellsChange).toHaveBeenCalledTimes(1);
	});

	it("cancels the edit when a row change moves the edited cell", async (): Promise<void> => {
		const onCellsChange = vi.fn<OnCellsChange>();
		renderGrid(onCellsChange);
		await openNameEditor();

		// A row rendered above the edited one pushes it down a place.
		const body = document.querySelector("tbody");
		const row = document.createElement("tr");
		row.setAttribute("data-row-id", "inserted-above");
		await mutateBody((): void => {
			body?.prepend(row);
		});
		expect(screen.queryByRole("textbox")).toBeNull();
		expect(onCellsChange).not.toHaveBeenCalled();
	});

	it("cancels the edit when a row change takes the edited cell away", async (): Promise<void> => {
		const onCellsChange = vi.fn<OnCellsChange>();
		renderGrid(onCellsChange);
		await openNameEditor();

		await mutateBody((): void => {
			firstRowCell("name").remove();
		});
		expect(screen.queryByRole("textbox")).toBeNull();
		expect(onCellsChange).not.toHaveBeenCalled();
	});
});
