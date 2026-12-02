// @vitest-environment jsdom
import { TableEngineCellSelection } from "../cell-selection";
import { positionTableEngineOutline } from "../cell-selection-fill";
import { TableEngineContainer, type TableEngineCellsChangeDetails, type TableEngineFeatures, type TableEngineTableLayout } from "../../table-engine/table-engine";
import { TableEngineTable } from "../../table-engine/table-engine-table";
import { TableEngineTestHarness, type TableEngineTestPerson } from "../../table-engine/testing/table-engine-test-harness";
import { cleanup, fireEvent, render } from "@testing-library/react";
import type { CellData, ColumnDef, RowData } from "@tanstack/react-table";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const LOCKED_ROW_ID = "p-2";

function parseAge(raw: string): CellData {
	const parsed = Number(raw);
	return raw.trim() === "" || Number.isNaN(parsed) ? undefined : parsed;
}

function isUnlocked(row: RowData): boolean {
	return !("id" in row) || row.id !== LOCKED_ROW_ID;
}

const COLUMNS: ColumnDef<TableEngineFeatures, TableEngineTestPerson>[] = [
	{ accessorKey: "name", header: "Name", meta: { cellEdit: { control: "text" } } },
	{ accessorKey: "email", header: "Email", meta: { cellEdit: { editable: isUnlocked } } },
	{ accessorKey: "age", header: "Age", meta: { cellEdit: { parse: parseAge } } },
	{ accessorKey: "role", header: "Role", meta: { cellEdit: { control: "text" } } },
];

const SELECTION_LAYOUT: TableEngineTableLayout = { cellSelection: true, cellFillHandle: true };

class ResizeObserverStub {
	public observe(): void {
		// jsdom: nothing to observe.
	}

	public disconnect(): void {
		// jsdom: nothing to observe.
	}
}

type ChangeHandler = (details: TableEngineCellsChangeDetails<TableEngineTestPerson>) => void;

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", ResizeObserverStub);
	Element.prototype.scrollIntoView = vi.fn();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

function renderGrid(onCellsChange: ChangeHandler, columns: ColumnDef<TableEngineFeatures, TableEngineTestPerson>[] = COLUMNS): void {
	render(
		<TableEngineTestHarness columns={columns} tableLayout={SELECTION_LAYOUT} onCellsChange={onCellsChange}>
			{() => (
				<TableEngineContainer>
					<TableEngineTable />
					<TableEngineCellSelection />
				</TableEngineContainer>
			)}
		</TableEngineTestHarness>,
	);
}

function cellElement(rowId: string, columnId: string): HTMLElement {
	const cell = document.querySelector<HTMLElement>(`tbody tr[data-row-id="${rowId}"] td[data-col-id="${columnId}"]`);
	if (cell === null) {
		throw new Error(`no cell ${rowId}/${columnId}`);
	}
	return cell;
}

function fillHandle(): HTMLElement {
	const handle = document.querySelector<HTMLElement>('[data-slot="table-engine-cell-fill-handle"]');
	if (handle === null) {
		throw new Error("no fill handle");
	}
	return handle;
}

/** Picks a cell, then drags its fill handle over `to` (the pointer lands on that cell). */
function dragFill(from: readonly [string, string], to: readonly [string, string]): void {
	fireEvent.mouseDown(cellElement(...from), { button: 0 });
	fireEvent.mouseUp(document);
	fireEvent.mouseDown(fillHandle(), { button: 0 });
	// jsdom has no layout: the pointer is wherever the test says it is.
	const target = cellElement(...to);
	document.elementFromPoint = (): Element => target;
	fireEvent.mouseMove(document, { clientX: 1, clientY: 1 });
}

/** A numeric series: each filled cell is the source plus how many rows and columns it lies from it. */
function stepSeries(value: CellData, rowOffset: number, columnOffset: number): CellData {
	return Number(value) + rowOffset + columnOffset;
}

const SERIES_COLUMNS: ColumnDef<TableEngineFeatures, TableEngineTestPerson>[] = [
	{ accessorKey: "name", header: "Name" },
	{ accessorKey: "age", header: "Age", meta: { cellEdit: { parse: parseAge, carry: stepSeries } } },
	{ accessorKey: "score", header: "Score", accessorFn: (row): number => row.age, meta: { cellEdit: { parse: parseAge, carry: stepSeries } } },
];

describe("the fill handle with a series", () => {
	it("continues a series down a column, one step per row", (): void => {
		const onCellsChange = vi.fn<ChangeHandler>();
		renderGrid(onCellsChange, SERIES_COLUMNS);
		dragFill(["p-1", "age"], ["p-3", "age"]);
		fireEvent.mouseUp(document);

		const [details] = onCellsChange.mock.lastCall ?? [];
		const [second, third] = details?.changes ?? [];
		expect(details?.changes.map((change) => change.rowId)).toStrictEqual(["p-2", "p-3"]);
		expect(Number(third?.value) - Number(second?.value)).toBe(1);
	});

	it("continues a series across columns, one step per column", (): void => {
		const onCellsChange = vi.fn<ChangeHandler>();
		renderGrid(onCellsChange, SERIES_COLUMNS);
		dragFill(["p-1", "age"], ["p-1", "score"]);
		fireEvent.mouseUp(document);

		const [details] = onCellsChange.mock.lastCall ?? [];
		expect(details?.changes.map((change) => change.columnId)).toStrictEqual(["score"]);
	});
});

describe("the fill handle off the grid", () => {
	it("previews nothing while the pointer is outside the grid's cells, and writes nothing when released there", (): void => {
		const onCellsChange = vi.fn<ChangeHandler>();
		renderGrid(onCellsChange);
		fireEvent.mouseDown(cellElement("p-1", "email"), { button: 0 });
		fireEvent.mouseUp(document);
		fireEvent.mouseDown(fillHandle(), { button: 0 });

		document.elementFromPoint = (): Element => document.body;
		fireEvent.mouseMove(document, { clientX: 1, clientY: 1 });
		document.elementFromPoint = (): null => null;
		fireEvent.mouseMove(document, { clientX: 2, clientY: 2 });
		expect(document.querySelectorAll('[data-cell-fill-target="true"]')).toHaveLength(0);
		fireEvent.mouseUp(document);

		expect(onCellsChange).not.toHaveBeenCalled();
	});

	it("writes nothing for a fill over cells it may not write", (): void => {
		const onCellsChange = vi.fn<ChangeHandler>();
		renderGrid(onCellsChange, SERIES_COLUMNS);
		dragFill(["p-1", "name"], ["p-2", "name"]);
		fireEvent.mouseUp(document);

		expect(onCellsChange).not.toHaveBeenCalled();
	});
});

describe("the fill handle", () => {
	it("fills down by repeating the source value, skipping the locked cell, and grows the selection", (): void => {
		const onCellsChange = vi.fn<ChangeHandler>();
		renderGrid(onCellsChange);
		dragFill(["p-1", "email"], ["p-3", "email"]);
		expect(document.querySelectorAll('[data-cell-fill-target="true"]')).toHaveLength(1);
		fireEvent.mouseUp(document);

		const [details] = onCellsChange.mock.lastCall ?? [];
		expect(details?.source).toBe("fill");
		expect(details?.changes.map((change) => [change.rowId, change.value])).toStrictEqual([["p-3", "alex@example.com"]]);
		expect(document.querySelectorAll('td[aria-selected="true"]').length).toBe(3);
	});

	it("fills right across columns through the target's parse, rejecting what it cannot read", (): void => {
		const onCellsChange = vi.fn<ChangeHandler>();
		renderGrid(onCellsChange);
		dragFill(["p-1", "email"], ["p-1", "age"]);
		fireEvent.mouseUp(document);

		const [details] = onCellsChange.mock.lastCall ?? [];
		expect(details?.changes).toHaveLength(0);
		expect(details?.rejected.map((rejection) => [rejection.columnId, rejection.reason])).toStrictEqual([["age", "invalid"]]);
	});

	it("fills right past a cell its row locks, writing nothing there and previewing nothing there", (): void => {
		const onCellsChange = vi.fn<ChangeHandler>();
		renderGrid(onCellsChange);
		dragFill([LOCKED_ROW_ID, "name"], [LOCKED_ROW_ID, "email"]);
		expect(document.querySelectorAll('[data-cell-fill-target="true"]')).toHaveLength(0);
		fireEvent.mouseUp(document);

		expect(onCellsChange).not.toHaveBeenCalled();
	});

	it("fills right into a column of the same kind as is", (): void => {
		const onCellsChange = vi.fn<ChangeHandler>();
		renderGrid(onCellsChange);
		dragFill(["p-1", "age"], ["p-1", "role"]);
		fireEvent.mouseUp(document);

		const [details] = onCellsChange.mock.lastCall ?? [];
		expect(details?.changes.map((change) => [change.columnId, change.value])).toStrictEqual([["role", 34]]);
	});

	it("is cancelled by Escape, and does nothing for a drag that never leaves the source", (): void => {
		const onCellsChange = vi.fn<ChangeHandler>();
		renderGrid(onCellsChange);
		dragFill(["p-1", "name"], ["p-4", "name"]);
		fireEvent.keyDown(document, { key: "Enter" });
		fireEvent.keyDown(document, { key: "Escape" });
		fireEvent.mouseUp(document);
		expect(onCellsChange).not.toHaveBeenCalled();
		expect(document.querySelector('[data-slot="table-engine-cell-fill-preview"]')).toBeNull();

		dragFill(["p-1", "name"], ["p-1", "name"]);
		fireEvent.mouseUp(document);
		expect(onCellsChange).not.toHaveBeenCalled();
	});
});

describe("positionTableEngineOutline", () => {
	it("hides without both corners, and spans them inside the scrolled viewport", (): void => {
		const outline = document.createElement("div");
		const viewport = document.createElement("div");
		const first = document.createElement("div");
		const far = document.createElement("div");
		vi.spyOn(viewport, "getBoundingClientRect").mockReturnValue(new DOMRect(10, 10, 500, 500));
		vi.spyOn(first, "getBoundingClientRect").mockReturnValue(new DOMRect(20, 30, 40, 20));
		vi.spyOn(far, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 90, 40, 20));

		positionTableEngineOutline(outline, viewport, first, null);
		expect(outline.style.display).toBe("none");

		positionTableEngineOutline(outline, viewport, first, far);
		expect([outline.style.display, outline.style.left, outline.style.top, outline.style.width, outline.style.height]).toStrictEqual([
			"block",
			"10px",
			"20px",
			"120px",
			"80px",
		]);
	});
});
