// @vitest-environment jsdom
// The DataTable shell's shared helpers. A column is named by its header, or by its id when the table does not hold
// it. A row drop tells `onReorder` which row moved onto which, and moves nothing dropped on nothing or on itself.
import { cleanup, render } from "@testing-library/react";
import type { DataTableRowMove } from "@workspace/ui-kit-logic";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { TableEngineTableInstance } from "../../table-engine/table-engine";
import { TableEngineTestHarness, type TableEngineTestPerson } from "../../table-engine/testing/table-engine-test-harness";
import { createDataTableRowDropHandler, getDataTableColumnTitle } from "../shared";

type Table = TableEngineTableInstance<TableEngineTestPerson>;

const ROWS = [
	{ id: "a", parentId: null },
	{ id: "b", parentId: null },
];

afterEach((): void => {
	cleanup();
});

function liveTable(): Table {
	const tables: Table[] = [];
	render(
		<TableEngineTestHarness>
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

describe("DataTable shared helpers", () => {
	it("names a column by its header, or by its id when the table does not hold it", (): void => {
		const table = liveTable();

		expect(getDataTableColumnTitle(table, "name")).toBe("Name");
		expect(getDataTableColumnTitle(table, "missing")).toBe("missing");
	});

	it("reports a row dropped on another, and nothing for a drop on nothing or on itself", (): void => {
		const onReorder = vi.fn<(move: DataTableRowMove) => void>();
		const handleDrop = createDataTableRowDropHandler(ROWS, onReorder);

		handleDrop({ active: { id: "a" }, over: null });
		handleDrop({ active: { id: "a" }, over: { id: "a" } });
		expect(onReorder).not.toHaveBeenCalled();

		handleDrop({ active: { id: "a" }, over: { id: "b" } });
		expect(onReorder).toHaveBeenCalledTimes(1);
		expect(onReorder.mock.lastCall?.at(0)).toMatchObject({ activeId: "a", overId: "b", parentId: null });
	});
});
