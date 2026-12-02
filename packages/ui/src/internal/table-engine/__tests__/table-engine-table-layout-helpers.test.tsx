// @vitest-environment jsdom
// Layout helpers at their edges. A table viewport with no parent measures itself for the fill. Pinned rows mark the
// boundary they share with the rows across from them even with no scrolling rows between, and mark none with nothing
// across. A span stops at the first header that is not the next covered column. An unmerged placeholder header draws
// nothing; a column without a fill share keeps its own size. A deep header tree still merges into one row per level.
import { cleanup, render } from "@testing-library/react";
import type { ColumnDef } from "@tanstack/react-table";
import * as React from "react";
import { afterEach, describe, expect, it } from "vitest";

import type { TableEngineFeatures, TableEngineTableInstance } from "../table-engine";
import {
	collectCoveredHeaders,
	columnSizeValue,
	getTableEngineTableAllFlatHeaders,
	getTableEngineTableFillMeasurementTarget,
	getTableEngineTableMergedHeaderGroups,
	getTableEngineTableResolvedRows,
	renderTableEngineTableHeadCellContent,
} from "../table-engine-table-layout";
import { TableEngineTestHarness, type TableEngineTestPerson, type TableEngineTestTableOptions } from "../testing/table-engine-test-harness";

type Columns = ColumnDef<TableEngineFeatures, TableEngineTestPerson>[];
type Table = TableEngineTableInstance<TableEngineTestPerson>;

const COLUMN_SIZE = 120;

const DEEP: Columns = [
	{ accessorKey: "name", header: "Name" },
	{
		id: "who",
		header: "Who",
		columns: [
			{ accessorKey: "email", header: "Email" },
			{ id: "deep", header: "Deep", columns: [{ accessorKey: "age", header: "Age" }] },
		],
	},
	{ accessorKey: "role", header: "Role" },
];

afterEach((): void => {
	cleanup();
});

function liveTable(options: { readonly columns?: Columns; readonly tableOptions?: TableEngineTestTableOptions } = {}): Table {
	const tables: Table[] = [];
	render(
		<TableEngineTestHarness {...(options.columns === undefined ? {} : { columns: options.columns })} tableOptions={options.tableOptions ?? {}}>
			{(table: Table): React.ReactNode => {
				tables.push(table);
				return null;
			}}
		</TableEngineTestHarness>,
	);
	const table = tables.at(-1);
	if (table === undefined) {
		throw new Error("grid never rendered");
	}
	return table;
}

describe("table layout helpers", () => {
	it("measures a parentless table viewport itself for the fill", (): void => {
		const loose = document.createElement("div");

		expect(getTableEngineTableFillMeasurementTarget(loose)).toBe(loose);
	});

	it("marks the boundary pinned rows share across no scrolling rows, and none with nothing across", (): void => {
		const split = liveTable({ tableOptions: { initialState: { rowPinning: { top: ["p-1", "p-2"], bottom: ["p-3", "p-4", "p-5"] } } } });
		const boundaries = getTableEngineTableResolvedRows(split, true).map(({ pinnedBoundary }) => pinnedBoundary ?? "none");
		expect(boundaries).toEqual(["none", "top", "bottom", "none", "none"]);
		cleanup();

		const topOnly = liveTable({ tableOptions: { initialState: { rowPinning: { top: ["p-1", "p-2", "p-3", "p-4", "p-5"], bottom: [] } } } });
		expect(getTableEngineTableResolvedRows(topOnly, true).every(({ pinnedBoundary }) => pinnedBoundary === undefined)).toBe(true);
	});

	it("stops a span at the first header that is not the next covered column", (): void => {
		const table = liveTable();
		const headers = table.getFlatHeaders();
		const [owner] = headers;
		const role = table.getColumn("role");
		if (owner === undefined || role === undefined) {
			throw new Error("headers missing");
		}

		expect(collectCoveredHeaders(headers, 0, owner, [role])).toEqual([]);
	});

	it("draws nothing for an unmerged placeholder header, and keeps a column without a fill share at its own size", (): void => {
		const table = liveTable({ columns: DEEP });
		const unmerged = getTableEngineTableAllFlatHeaders(table).find((header) => header.isPlaceholder && header.rowSpan === 0);
		if (unmerged === undefined) {
			throw new Error("no unmerged placeholder");
		}

		expect(renderTableEngineTableHeadCellContent(unmerged)).toBeNull();
		expect(columnSizeValue("name", COLUMN_SIZE, new Map())).toBe(String(COLUMN_SIZE));
	});

	it("merges a deep header tree into one row per level, each named by its families' groups", (): void => {
		const table = liveTable({ columns: DEEP, tableOptions: { initialState: { columnPinning: { start: ["name"], end: [] } } } });
		const groups = getTableEngineTableMergedHeaderGroups(table);

		expect(groups.map((group) => group.id.split(":").length)).toEqual([3, 3, 3]);
	});
});
