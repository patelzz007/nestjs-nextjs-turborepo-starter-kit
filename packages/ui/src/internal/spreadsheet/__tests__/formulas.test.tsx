// @vitest-environment jsdom
// The spreadsheet's formula grid and column helpers on their own: a formula cell's value and a cell's A1 address, and
// none for a cell off the grid; a formula-aware cell with no renderer of its own; and A1 headers keeping a title.
import type { ColumnDef } from "@tanstack/react-table";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SPREADSHEET_ROW_NUMBER_COLUMN_ID, createSpreadsheetGrid, withSpreadsheetA1Headers, withSpreadsheetFormulas } from "../formulas";
import { TableEngineContainer, type TableEngineFeatures, type TableEngineTableInstance } from "../../table-engine/table-engine";
import { TableEngineTable } from "../../table-engine/table-engine-table";
import {
	TABLE_ENGINE_TEST_PEOPLE,
	TableEngineResizeObserverStub,
	TableEngineTestHarness,
	type TableEngineTestPerson,
} from "../../table-engine/testing/table-engine-test-harness";

/** The first person's name is a formula. */
const PEOPLE: readonly TableEngineTestPerson[] = TABLE_ENGINE_TEST_PEOPLE.map((person, index) => (index === 0 ? { ...person, name: "=1+2" } : person));

const COLUMNS: ColumnDef<TableEngineFeatures, TableEngineTestPerson>[] = [
	{ accessorKey: "name", header: "Name" },
	{ accessorKey: "age", header: "Age" },
	// A value the formula engine cannot read (an object) shows as nothing.
	{ id: "tags", header: "Tags", accessorFn: (person: TableEngineTestPerson): readonly string[] => [person.role] },
];

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", TableEngineResizeObserverStub);
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

function renderGrid(columns: ColumnDef<TableEngineFeatures, TableEngineTestPerson>[]): () => TableEngineTableInstance<TableEngineTestPerson> {
	const tables: TableEngineTableInstance<TableEngineTestPerson>[] = [];
	render(
		<TableEngineTestHarness data={PEOPLE} columns={columns}>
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
	return (): TableEngineTableInstance<TableEngineTestPerson> => {
		const latest = tables.at(-1);
		if (latest === undefined) {
			throw new Error("grid never rendered");
		}
		return latest;
	};
}

describe("createSpreadsheetGrid", () => {
	it("evaluates a formula cell, and gives no value for plain cells or cells off the grid", () => {
		const table = renderGrid(withSpreadsheetA1Headers(COLUMNS));
		const grid = createSpreadsheetGrid(table());

		expect(grid.formulaValueOf("p-1", "name")).toEqual(expect.objectContaining({ kind: "number", value: 3 }));
		expect(grid.formulaValueOf("p-1", "age")).toBeNull();
		expect(grid.formulaValueOf("p-1", SPREADSHEET_ROW_NUMBER_COLUMN_ID)).toBeNull();
		expect(grid.formulaValueOf("ghost", "name")).toBeNull();
	});

	it("addresses cells A1-style, and has no address for a cell off the grid", () => {
		const table = renderGrid(withSpreadsheetA1Headers(COLUMNS));
		const grid = createSpreadsheetGrid(table());

		expect(grid.addressOf("p-2", "age")).toBe("B2");
		expect(grid.addressOf("p-1", SPREADSHEET_ROW_NUMBER_COLUMN_ID)).toBeNull();
		expect(grid.addressOf("ghost", "age")).toBeNull();
	});
});

describe("withSpreadsheetFormulas", () => {
	it("shows a cell without a renderer as its text, and a value the engine cannot read as nothing", () => {
		renderGrid(withSpreadsheetFormulas(COLUMNS));

		expect(screen.getByRole("cell", { name: "Sarah Chen" })).toBeDefined();
		// One empty tags cell per person.
		expect(screen.getAllByRole("cell", { name: "" })).toHaveLength(PEOPLE.length);
	});
});

describe("withSpreadsheetA1Headers", () => {
	it("keeps a column's own title, its string header, or else its letter, for menus and the editor", () => {
		const [rowNumbers, titled, named, drawn] = withSpreadsheetA1Headers<TableEngineTestPerson>([
			{ accessorKey: "name", header: "Name", meta: { headerTitle: "Full name" } },
			{ accessorKey: "age", header: "Age" },
			{ accessorKey: "role", header: (): string => "Role" },
		]);

		expect(rowNumbers?.id).toBe(SPREADSHEET_ROW_NUMBER_COLUMN_ID);
		expect([titled, named, drawn].map((column) => column?.meta?.headerTitle)).toEqual(["Full name", "Age", "C"]);
	});
});
