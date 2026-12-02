// @vitest-environment jsdom
// The fill session's refusals and its quiet pointer paths, driven directly. It refuses to start over several regions,
// with nothing selected, or when the source rows are off the page. A pointer over a row the session never saw does
// nothing; dragging back onto the source clears the preview, and a release there writes nothing.
import type { ColumnDef } from "@tanstack/react-table";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { startTableEngineFillSession } from "../cell-selection-fill";
import { TableEngineContainer, type TableEngineCellsChangeDetails, type TableEngineFeatures, type TableEngineTableInstance } from "../../table-engine/table-engine";
import { TableEngineTable } from "../../table-engine/table-engine-table";
import {
	TableEngineResizeObserverStub,
	TableEngineTestHarness,
	type TableEngineTestPerson,
	type TableEngineTestTableOptions,
} from "../../table-engine/testing/table-engine-test-harness";

type ChangeHandler = (details: TableEngineCellsChangeDetails<TableEngineTestPerson>) => void;

const PAGED: TableEngineTestTableOptions = { initialState: { pagination: { pageIndex: 0, pageSize: 2 } } };
const UNPAGED: TableEngineTestTableOptions = {};

const COLUMNS: ColumnDef<TableEngineFeatures, TableEngineTestPerson>[] = [
	{ accessorKey: "name", header: "Name", meta: { cellEdit: { control: "text" } } },
	{ accessorKey: "role", header: "Role", meta: { cellEdit: { control: "text" } } },
];

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", TableEngineResizeObserverStub);
	Element.prototype.scrollIntoView = vi.fn();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
	Reflect.deleteProperty(document, "elementFromPoint");
});

interface Rendered {
	readonly table: () => TableEngineTableInstance<TableEngineTestPerson>;
	readonly viewport: HTMLElement;
}

function renderGrid(tableOptions: TableEngineTestTableOptions): Rendered {
	const tables: TableEngineTableInstance<TableEngineTestPerson>[] = [];
	const { container } = render(
		<TableEngineTestHarness columns={COLUMNS} tableOptions={tableOptions} tableLayout={{ cellSelection: true }}>
			{(table) => {
				tables.push(table);
				return (
					<TableEngineContainer>
						<TableEngineTable />
					</TableEngineContainer>
				);
			}}
		</TableEngineTestHarness>,
	);
	return {
		viewport: container,
		table: (): TableEngineTableInstance<TableEngineTestPerson> => {
			const latest = tables.at(-1);
			if (latest === undefined) {
				throw new Error("grid never rendered");
			}
			return latest;
		},
	};
}

function select(table: TableEngineTableInstance<TableEngineTestPerson>, rowId: string, columnId: string, mode: "replace" | "include" = "replace"): void {
	act((): void => {
		table.selectCellRange({ anchorRowId: rowId, anchorColumnId: columnId, focusRowId: rowId, focusColumnId: columnId }, { mode });
	});
}

function pointAt(element: Element): void {
	document.elementFromPoint = (): Element => element;
	fireEvent.mouseMove(document, { clientX: 1, clientY: 1 });
}

function cell(viewport: HTMLElement, rowId: string, columnId: string): HTMLElement {
	const found = viewport.querySelector<HTMLElement>(`tbody tr[data-row-id="${rowId}"] td[data-col-id="${columnId}"]`);
	if (found === null) {
		throw new Error(`no cell ${rowId}/${columnId}`);
	}
	return found;
}

function isFilling(viewport: HTMLElement): boolean {
	return viewport.hasAttribute("data-cell-filling");
}

describe("startTableEngineFillSession", () => {
	it("refuses to start over several regions or with nothing selected", (): void => {
		const { table, viewport } = renderGrid(UNPAGED);
		startTableEngineFillSession({ table: table(), viewport, onCellsChange: undefined });
		expect(isFilling(viewport)).toBe(false);

		select(table(), "p-1", "name");
		select(table(), "p-3", "role", "include");
		startTableEngineFillSession({ table: table(), viewport, onCellsChange: undefined });
		expect(isFilling(viewport)).toBe(false);
	});

	it("refuses to start when the source rows are off the page", (): void => {
		const { table, viewport } = renderGrid(PAGED);
		select(table(), "p-4", "name");
		startTableEngineFillSession({ table: table(), viewport, onCellsChange: undefined });
		expect(isFilling(viewport)).toBe(false);
	});

	it("ignores a row it never saw, clears the preview back on the source, and writes nothing released there", (): void => {
		const onCellsChange = vi.fn<ChangeHandler>();
		const { table, viewport } = renderGrid(UNPAGED);
		select(table(), "p-1", "name");
		startTableEngineFillSession({ table: table(), viewport, onCellsChange });
		expect(isFilling(viewport)).toBe(true);

		const ghostRow = document.createElement("tr");
		ghostRow.setAttribute("data-row-id", "ghost");
		const ghostCell = document.createElement("td");
		ghostCell.setAttribute("data-col-id", "name");
		ghostRow.append(ghostCell);
		viewport.querySelector("tbody")?.append(ghostRow);
		pointAt(ghostCell);
		expect(viewport.querySelector("[data-cell-fill-target]")).toBeNull();

		pointAt(cell(viewport, "p-3", "name"));
		expect(viewport.querySelectorAll("[data-cell-fill-target]")).toHaveLength(2);
		pointAt(cell(viewport, "p-1", "name"));
		expect(viewport.querySelector("[data-cell-fill-target]")).toBeNull();
		fireEvent.mouseUp(document);
		expect(isFilling(viewport)).toBe(false);
		expect(onCellsChange).not.toHaveBeenCalled();
	});
});
