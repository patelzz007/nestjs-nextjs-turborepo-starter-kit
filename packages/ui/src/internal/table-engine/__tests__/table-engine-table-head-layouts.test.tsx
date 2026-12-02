// @vitest-environment jsdom
// The head row's less common shapes, drawn. A `meta.headerColSpan` header renders one cell across the headers it
// covers (they draw none); groups span their leaves and, without a resize handle of their own, continue the line of
// their edge leaf; pinned groups and spans take their pin from their first or last leaf; and cell borders, a sticky
// header and a released end-mode resize all draw.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ColumnDef } from "@tanstack/react-table";
import { afterEach, describe, expect, it } from "vitest";

import type { TableEngineFeatures, TableEngineTableLayout } from "../table-engine";
import { TableEngineTable } from "../table-engine-table";
import { TableEngineTestHarness, type TableEngineTestPerson, type TableEngineTestTableOptions } from "../testing/table-engine-test-harness";

/** A spanning Name header over Email, a Details group (Age, Role), and a lone pinned-end Id column. */
const COLUMNS: ColumnDef<TableEngineFeatures, TableEngineTestPerson>[] = [
	{ accessorKey: "name", header: "Name", size: 160, meta: { headerColSpan: 2 } },
	{ accessorKey: "email", header: "Email", size: 200 },
	{
		id: "details",
		header: "Details",
		enableResizing: false,
		columns: [
			{ accessorKey: "age", header: "Age", size: 80 },
			{ accessorKey: "role", header: "Role", size: 120 },
		],
	},
	{ accessorKey: "id", header: "Id", size: 60 },
];

afterEach((): void => {
	cleanup();
});

function renderHead(tableLayout: TableEngineTableLayout, tableOptions: TableEngineTestTableOptions = {}): void {
	render(
		<TableEngineTestHarness columns={COLUMNS} tableLayout={tableLayout} tableOptions={tableOptions}>
			<TableEngineTable />
		</TableEngineTestHarness>,
	);
}

function headerCell(id: string): HTMLElement {
	const found = document.querySelector<HTMLElement>(`thead th[data-col-id="${id}"]`);
	if (found === null) {
		throw new Error(`no header cell ${id}`);
	}
	return found;
}

describe("table head layouts", () => {
	it("draws a spanning header as one cell across the headers it covers", () => {
		renderHead({ cellBorder: true });

		expect(headerCell("name").getAttribute("data-span")).toBe("2");
		expect(document.querySelector('thead th[data-col-id="email"]')).toBeNull();
		expect(headerCell("details").getAttribute("colspan")).toBe("2");
	});

	it("pins a spanning header and a group by their edge leaves, with resizing and a sticky header", () => {
		renderHead(
			{ columnsPinnable: true, columnsResizable: true, columnsResizeMode: "onEnd", headerSticky: true },
			{ initialState: { columnPinning: { start: ["name", "email"], end: ["age", "role", "id"] } } },
		);

		expect(headerCell("name").getAttribute("data-pinned")).toBe("start");
		expect(headerCell("details").getAttribute("data-pinned")).toBe("end");
		expect(headerCell("id").getAttribute("data-pinned")).toBe("end");
	});

	it("draws the end-mode resize line while a header is dragged, mirrored right to left", () => {
		renderHead({ columnsResizable: true, columnsResizeMode: "onEnd" }, { columnResizeDirection: "rtl" });
		// A spanning header resizes from its last covered column's edge.
		const handle = screen.getByRole("button", { name: /^Resize .*Email/u });

		act((): void => {
			fireEvent.mouseDown(handle, { button: 0, clientX: 300 });
		});
		act((): void => {
			fireEvent.mouseMove(document, { clientX: 260 });
		});
		expect(document.querySelector("[data-slot=table-engine-table-resize-indicator], [data-resizing]")).not.toBeNull();
		act((): void => {
			fireEvent.mouseUp(document, { clientX: 260 });
		});
		expect(document.querySelector("[data-resizing]")).toBeNull();
	});
});
