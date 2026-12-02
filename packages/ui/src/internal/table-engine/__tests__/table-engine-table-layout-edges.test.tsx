// @vitest-environment jsdom
// Layout helpers on a live table. A resizable column's header draws its resting line at its end, except: an
// end-pinned column draws it at its start (none when pinned columns are sticky), a start-pinned one at its end (none
// when sticky), the last column and a bordered table draw none, and nor does the last center column before sticky
// end-pinned ones. Pinned rows are split from the scrolling ones, the boundary marked only where content follows.
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { TableEngineTableLayoutSchema, type TableEngineTableInstance, type TableEngineTableLayout } from "../table-engine";
import { getTableEngineHeaderLineEdge, getTableEngineTableResolvedRows } from "../table-engine-table-layout";
import { TableEngineTestHarness, type TableEngineTestPerson, type TableEngineTestTableOptions } from "../testing/table-engine-test-harness";

afterEach((): void => {
	cleanup();
});

/** Renders the harness and hands back its live table. */
function liveTable(tableOptions: TableEngineTestTableOptions = {}): TableEngineTableInstance<TableEngineTestPerson> {
	const rendered: TableEngineTableInstance<TableEngineTestPerson>[] = [];
	render(
		<TableEngineTestHarness tableOptions={tableOptions}>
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

function edgeOf(table: TableEngineTableInstance<TableEngineTestPerson>, layout: TableEngineTableLayout, columnId: string): "start" | "end" | null {
	const column = table.getColumn(columnId);
	if (column === undefined) {
		throw new Error(`no column ${columnId}`);
	}
	return getTableEngineHeaderLineEdge(table, TableEngineTableLayoutSchema.parse(layout), column);
}

const PINNED: TableEngineTestTableOptions = { initialState: { columnPinning: { start: ["name"], end: ["role"] } } };

describe("getTableEngineHeaderLineEdge", () => {
	it("draws nothing unless the columns resize", (): void => {
		const table = liveTable();
		expect(edgeOf(table, {}, "email")).toBeNull();
	});

	it("draws a center column's line at its end, and none for the last column or a bordered table", (): void => {
		const table = liveTable();
		expect(edgeOf(table, { columnsResizable: true }, "email")).toBe("end");
		expect(edgeOf(table, { columnsResizable: true }, "role")).toBeNull();
		expect(edgeOf(table, { columnsResizable: true, cellBorder: true }, "email")).toBeNull();
	});

	it("draws pinned columns' lines on their inner side unless pinned columns are sticky", (): void => {
		const table = liveTable(PINNED);
		expect(edgeOf(table, { columnsResizable: true }, "role")).toBe("start");
		expect(edgeOf(table, { columnsResizable: true, columnsPinnable: true }, "role")).toBeNull();
		expect(edgeOf(table, { columnsResizable: true }, "name")).toBe("end");
		expect(edgeOf(table, { columnsResizable: true, columnsPinnable: true }, "name")).toBeNull();
		// The last center column sits against the sticky end-pinned ones.
		expect(edgeOf(table, { columnsResizable: true, columnsPinnable: true }, "age")).toBeNull();
		expect(edgeOf(table, { columnsResizable: true, columnsPinnable: true }, "email")).toBe("end");
	});
});

describe("getTableEngineTableResolvedRows", () => {
	it("marks a pinned boundary only where scrolling content follows", (): void => {
		const onlyPinned = liveTable({ initialState: { rowPinning: { top: ["p-1"], bottom: [] } } });
		const boundaries = getTableEngineTableResolvedRows(onlyPinned, true).map((entry): string => entry.pinnedBoundary ?? "-");
		expect(boundaries.at(0)).toBe("top");

		cleanup();
		const bottomOnly = liveTable({ initialState: { rowPinning: { top: [], bottom: ["p-1"] } } });
		const last = getTableEngineTableResolvedRows(bottomOnly, true).at(-1);
		expect(last?.pinnedBoundary).toBe("bottom");
		expect(getTableEngineTableResolvedRows(bottomOnly, false).every((entry): boolean => entry.pinnedBoundary === undefined)).toBe(true);
	});
});
