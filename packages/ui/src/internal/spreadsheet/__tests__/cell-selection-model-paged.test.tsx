// @vitest-environment jsdom
// The selection model over a paged grid with a column opted out of selection. Rows off the page are not counted,
// copied, cleared or pasted into, and the opted-out column is compacted away; a region made only of that column
// pastes nothing, and a region that starts off the page has nowhere to paste. A focused cell an exclude carved out
// falls back to the newest bound. A row element with no id is not a row, and a region past the grid selects nothing.
import type { ColumnDef } from "@tanstack/react-table";
import { act, cleanup, render } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
	buildTableEngineClearDetails,
	buildTableEnginePasteDetails,
	getTableEngineActiveBound,
	getTableEngineActiveCorner,
	getTableEngineActiveRegionGrid,
	getTableEngineDomRowIds,
	getTableEngineRenderedRowIds,
	getTableEngineVisibleSelectedCellCount,
	selectTableEngineRegion,
} from "../cell-selection-model";
import { getTableEngineWritableCellEdit } from "../cell-selection-clipboard";
import { TableEngineContainer, type TableEngineFeatures, type TableEngineTableInstance } from "../../table-engine/table-engine";
import { TableEngineTable } from "../../table-engine/table-engine-table";
import {
	TABLE_ENGINE_TEST_PEOPLE,
	TableEngineResizeObserverStub,
	TableEngineTestHarness,
	type TableEngineTestPerson,
	type TableEngineTestTableOptions,
} from "../../table-engine/testing/table-engine-test-harness";

const PAGE_SIZE = 2;
const PAGED: TableEngineTestTableOptions = { initialState: { pagination: { pageIndex: 0, pageSize: PAGE_SIZE } } };
const OFF_GRID_INDEX = 99;
/** Name, email and role: age opts out of selection. */
const SELECTABLE_COLUMNS = 3;

const COLUMNS: ColumnDef<TableEngineFeatures, TableEngineTestPerson>[] = [
	{ accessorKey: "name", header: "Name", meta: { cellEdit: { control: "text" } } },
	{ accessorKey: "email", header: "Email", meta: { cellEdit: { clearValue: "" } } },
	{ accessorKey: "age", header: "Age", enableCellSelection: false },
	{ accessorKey: "role", header: "Role", meta: { cellEdit: { control: "text" } } },
];

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", TableEngineResizeObserverStub);
	Element.prototype.scrollIntoView = vi.fn();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

interface Rendered {
	readonly table: () => TableEngineTableInstance<TableEngineTestPerson>;
	readonly viewport: HTMLElement;
}

function renderPaged(columns: ColumnDef<TableEngineFeatures, TableEngineTestPerson>[] = COLUMNS): Rendered {
	const tables: TableEngineTableInstance<TableEngineTestPerson>[] = [];
	const { container } = render(
		<TableEngineTestHarness columns={columns} tableOptions={PAGED} tableLayout={{ cellSelection: true }}>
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

function select(
	table: TableEngineTableInstance<TableEngineTestPerson>,
	from: readonly [string, string],
	to: readonly [string, string],
	mode: "replace" | "include" | "exclude" = "replace",
): void {
	const [anchorRowId, anchorColumnId] = from;
	const [focusRowId, focusColumnId] = to;
	act((): void => {
		table.selectCellRange({ anchorRowId, anchorColumnId, focusRowId, focusColumnId }, { mode });
	});
}

describe("selection model on a paged grid", () => {
	it("counts, copies, clears and pastes only the page's rows and the selectable columns", (): void => {
		const { table, viewport } = renderPaged();
		select(table(), ["p-1", "name"], ["p-4", "role"]);

		expect(getTableEngineRenderedRowIds(table(), viewport)).toEqual(new Set(["p-1", "p-2"]));
		expect(getTableEngineVisibleSelectedCellCount(table(), viewport)).toBe(PAGE_SIZE * SELECTABLE_COLUMNS);
		expect(getTableEngineActiveRegionGrid(table(), viewport)).toEqual([
			["Alex Johnson", "alex@example.com", "Engineer"],
			["Sarah Chen", "sarah@example.com", "Designer"],
		]);
		expect(buildTableEngineClearDetails(table(), "cut", true, viewport)?.changes.map(({ rowId, columnId }) => `${rowId}/${columnId}`)).toEqual([
			"p-1/name",
			"p-1/email",
			"p-1/role",
			"p-2/name",
			"p-2/email",
			"p-2/role",
		]);
		expect(buildTableEnginePasteDetails(table(), [["x"]], viewport)?.target.rowCount).toBe(PAGE_SIZE);
	});

	it("pastes nothing into a region of only the opted-out column, or one that starts off the page", (): void => {
		const { table, viewport } = renderPaged();
		select(table(), ["p-1", "age"], ["p-2", "age"]);
		expect(buildTableEnginePasteDetails(table(), [["1"]], viewport)).toBeNull();

		select(table(), ["p-3", "name"], ["p-4", "name"]);
		expect(buildTableEnginePasteDetails(table(), [["x"]], viewport)).toBeNull();
	});

	it("falls back to the newest bound when an exclude carved out the focused cell", (): void => {
		const { table } = renderPaged();
		select(table(), ["p-1", "name"], ["p-2", "role"]);
		select(table(), ["p-1", "name"], ["p-1", "name"], "exclude");
		const bounds = table().getCellSelectionBounds();
		expect(getTableEngineActiveBound(table())).toEqual(bounds.at(-1));
	});

	it("copies nothing from a region whose rows are all off the page", (): void => {
		const { table, viewport } = renderPaged();
		select(table(), ["p-3", "name"], ["p-4", "role"]);
		expect(getTableEngineActiveRegionGrid(table(), viewport)).toBeNull();
	});

	it("pastes nothing into a region of an opted-out last column", (): void => {
		const { table, viewport } = renderPaged([
			{ accessorKey: "name", header: "Name", meta: { cellEdit: { control: "text" } } },
			{ accessorKey: "age", header: "Age", enableCellSelection: false },
		]);
		select(table(), ["p-1", "age"], ["p-2", "age"]);
		expect(buildTableEnginePasteDetails(table(), [["1"]], viewport)).toBeNull();
	});

	it("treats a column marked never editable as read-only, and one editable per row by its rule", (): void => {
		const { table } = renderPaged([
			{ accessorKey: "name", header: "Name", meta: { cellEdit: { control: "text", editable: false } } },
			{ accessorKey: "role", header: "Role", meta: { cellEdit: { control: "text", editable: (person: TableEngineTestPerson): boolean => person.role === "Designer" } } },
		]);
		const [alex, sarah] = TABLE_ENGINE_TEST_PEOPLE;
		const name = table().getColumn("name");
		const role = table().getColumn("role");
		if (name === undefined || role === undefined || alex === undefined || sarah === undefined) {
			throw new Error("fixture columns missing");
		}

		expect(getTableEngineWritableCellEdit(name, alex)).toBeNull();
		expect(getTableEngineWritableCellEdit(role, alex)).toBeNull();
		expect(getTableEngineWritableCellEdit(role, sarah)).not.toBeNull();
		expect(getTableEngineWritableCellEdit(role)).not.toBeNull();
	});

	it("takes the newest bound when the newest range is anchored on a row that does not exist", (): void => {
		const { table } = renderPaged();
		select(table(), ["p-1", "name"], ["p-2", "email"]);
		select(table(), ["ghost", "name"], ["p-2", "name"], "include");

		expect(table().getFocusedCell()).toBeUndefined();
		expect(getTableEngineActiveBound(table())).toEqual(table().getCellSelectionBounds().at(-1));
		expect(getTableEngineActiveCorner(table())).toBeNull();
	});

	it("has no active corner while only an exclusion is selected", (): void => {
		const { table } = renderPaged();
		select(table(), ["p-1", "name"], ["p-1", "name"], "exclude");

		expect(table().getFocusedCell()).toBeDefined();
		expect(getTableEngineActiveBound(table())).toBeNull();
		expect(getTableEngineActiveCorner(table())).toBeNull();
	});

	it("selects nothing for a region past the grid", (): void => {
		const { table } = renderPaged();
		select(table(), ["p-1", "name"], ["p-1", "name"]);
		act((): void => {
			selectTableEngineRegion(table(), { startRowIndex: OFF_GRID_INDEX, endRowIndex: OFF_GRID_INDEX, rowCount: 1, startColumnIndex: 0, endColumnIndex: 0 });
		});
		expect(table().getCellSelectionBounds()).toHaveLength(1);
	});
});

describe("getTableEngineDomRowIds", () => {
	it("skips a row element with an empty id", (): void => {
		const viewport = document.createElement("div");
		const table = document.createElement("table");
		const body = document.createElement("tbody");
		for (const id of ["", "p-9"]) {
			const row = document.createElement("tr");
			row.setAttribute("data-row-id", id);
			body.append(row);
		}
		table.append(body);
		viewport.append(table);
		expect(getTableEngineDomRowIds(viewport)).toEqual(["p-9"]);
	});
});
