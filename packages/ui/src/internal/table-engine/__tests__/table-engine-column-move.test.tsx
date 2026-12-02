// @vitest-environment jsdom
// Moving columns. A leaf moves past its rendered neighbours within its own pin family (start, center or end); the
// first has nothing before it, the last nothing after; a group column moves as its leaves. Re-seating fills the
// consumer's partial order from the definition order, and refuses an anchor it cannot find.
import type { ColumnDef } from "@tanstack/react-table";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { TableEngineFeatures, TableEngineTableInstance } from "../table-engine";
import { getTableEngineColumnMoveTargets, moveTableEngineColumns } from "../table-engine-column-header";
import { TableEngineTestHarness, type TableEngineTestPerson, type TableEngineTestTableOptions } from "../testing/table-engine-test-harness";

afterEach((): void => {
	cleanup();
});

const GROUPED: ColumnDef<TableEngineFeatures, TableEngineTestPerson>[] = [
	{ accessorKey: "name", header: "Name" },
	{
		id: "contact",
		header: "Contact",
		columns: [
			{ accessorKey: "email", header: "Email" },
			{ accessorKey: "age", header: "Age" },
		],
	},
	{ accessorKey: "role", header: "Role" },
];

function liveTable(
	columns: ColumnDef<TableEngineFeatures, TableEngineTestPerson>[] | undefined,
	tableOptions: TableEngineTestTableOptions = {},
): TableEngineTableInstance<TableEngineTestPerson> {
	const rendered: TableEngineTableInstance<TableEngineTestPerson>[] = [];
	render(
		<TableEngineTestHarness {...(columns === undefined ? {} : { columns })} tableOptions={tableOptions}>
			{(table): React.ReactNode => {
				rendered.push(table);
				return null;
			}}
		</TableEngineTestHarness>,
	);
	const live = rendered.at(-1);
	if (live === undefined) {
		throw new Error("the harness never rendered");
	}
	return live;
}

function targetsOf(table: TableEngineTableInstance<TableEngineTestPerson>, id: string): ReturnType<typeof getTableEngineColumnMoveTargets> {
	const column = table.getColumn(id);
	if (column === undefined) {
		throw new Error(`no column ${id}`);
	}
	return getTableEngineColumnMoveTargets(column);
}

describe("getTableEngineColumnMoveTargets", () => {
	it("moves a leaf past its neighbours, with nothing past either end", (): void => {
		const table = liveTable(undefined);
		expect(targetsOf(table, "email")).toEqual({ moving: ["email"], before: ["name"], after: ["age"] });
		expect(targetsOf(table, "name").before).toBeUndefined();
		expect(targetsOf(table, "role").after).toBeUndefined();
	});

	it("keeps a pinned leaf within its own family, and moves a group as its leaves", (): void => {
		const pinned = liveTable(undefined, { initialState: { columnPinning: { start: ["name", "email"], end: ["role"] } } });
		expect(targetsOf(pinned, "email")).toEqual({ moving: ["email"], before: ["name"], after: undefined });
		expect(targetsOf(pinned, "role")).toEqual({ moving: ["role"], before: undefined, after: undefined });
		cleanup();

		const grouped = liveTable(GROUPED);
		const group = targetsOf(grouped, "contact");
		expect(group.moving).toEqual(["contact"]);
		expect(targetsOf(grouped, "role").before).toEqual(["email", "age"]);
	});
});

describe("moveTableEngineColumns", () => {
	const DEFINITION = ["name", "email", "age", "role"];

	it("re-seats before or after a neighbour, completing a partial order", (): void => {
		expect(moveTableEngineColumns(["age"], DEFINITION, ["role"], ["name"], "before")).toEqual(["age", "role", "name", "email"]);
		expect(moveTableEngineColumns([], DEFINITION, ["name"], ["email", "age"], "after")).toEqual(["email", "age", "name", "role"]);
	});

	it("refuses an anchor it cannot find", (): void => {
		expect(moveTableEngineColumns([], DEFINITION, ["name"], ["ghost"], "before")).toBeNull();
		expect(moveTableEngineColumns([], DEFINITION, ["name"], [], "after")).toBeNull();
	});
});
