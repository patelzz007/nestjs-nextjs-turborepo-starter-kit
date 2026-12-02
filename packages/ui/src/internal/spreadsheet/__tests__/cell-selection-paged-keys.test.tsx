// @vitest-environment jsdom
// Jump keys on a paged grid. Ctrl+End walks its target back to the last row this page shows instead of an off-page
// row, Shift extends the range only that far, and Ctrl+Home comes back. With a measured row and viewport, PageDown
// jumps by what fits, still never past the page.
import type { ColumnDef } from "@tanstack/react-table";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TableEngineCellSelection } from "../cell-selection";
import { TableEngineContainer, type TableEngineFeatures } from "../../table-engine/table-engine";
import { TableEngineTable } from "../../table-engine/table-engine-table";
import {
	TableEngineResizeObserverStub,
	TableEngineTestHarness,
	type TableEngineTestPerson,
	type TableEngineTestTableOptions,
} from "../../table-engine/testing/table-engine-test-harness";

const PAGE_SIZE = 2;
const PAGED: TableEngineTestTableOptions = { initialState: { pagination: { pageIndex: 0, pageSize: PAGE_SIZE } } };
const ROW_PX = 30;
const VIEW_PX = 300;

const COLUMNS: ColumnDef<TableEngineFeatures, TableEngineTestPerson>[] = [
	{ accessorKey: "name", header: "Name" },
	{ accessorKey: "age", header: "Age", enableCellSelection: false },
	{ accessorKey: "role", header: "Role" },
];

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", TableEngineResizeObserverStub);
	Element.prototype.scrollIntoView = vi.fn();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

function renderPaged(): void {
	render(
		<TableEngineTestHarness columns={COLUMNS} tableOptions={PAGED} tableLayout={{ cellSelection: true }}>
			{(): React.ReactNode => (
				<TableEngineContainer>
					<TableEngineTable />
					<TableEngineCellSelection />
				</TableEngineContainer>
			)}
		</TableEngineTestHarness>,
	);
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

function grid(): HTMLElement {
	return screen.getByRole("grid");
}

function focused(): string {
	const found = grid().querySelector("[data-cell-focused]");
	return `${found?.closest("tr")?.getAttribute("data-row-id") ?? ""}/${found?.getAttribute("data-col-id") ?? ""}`;
}

function selected(): string[] {
	return [...document.querySelectorAll('td[aria-selected="true"]')].map(
		(found): string => `${found.closest("tr")?.getAttribute("data-row-id") ?? ""}/${found.getAttribute("data-col-id") ?? ""}`,
	);
}

function rowBox(): DOMRect {
	return new DOMRect(0, 0, VIEW_PX, ROW_PX);
}

describe("jump keys on a paged grid", () => {
	it("stops Ctrl+End at the page's last row, extends only that far with Shift, and comes back with Ctrl+Home", (): void => {
		renderPaged();
		press("p-1", "name");

		fireEvent.keyDown(grid(), { key: "End", ctrlKey: true });
		expect(focused()).toBe("p-2/role");
		fireEvent.keyDown(grid(), { key: "Home", ctrlKey: true });
		expect(focused()).toBe("p-1/name");

		fireEvent.keyDown(grid(), { key: "End", ctrlKey: true, shiftKey: true });
		expect(selected()).toEqual(["p-1/name", "p-1/role", "p-2/name", "p-2/role"]);
	});

	it("pages down by what fits, never past the page", (): void => {
		vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(rowBox);
		vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(VIEW_PX);
		renderPaged();
		press("p-1", "name");

		fireEvent.keyDown(grid(), { key: "PageDown" });
		expect(focused()).toBe("p-2/name");
		fireEvent.keyDown(grid(), { key: "PageUp" });
		expect(focused()).toBe("p-1/name");
	});
});
