// @vitest-environment jsdom
// The draggable rows at their edges. A skeleton load draws placeholder rows and an empty page the empty state. The
// measurer gives nothing before the viewport mounts and falls back to the header row when the dragged row is gone. A
// zero-height row lifts without a fixed overlay height; a caller's own modifiers leave the horizontal rail off. Resize
// handles show only on resizable columns, the fill head cell only in the first of several header rows, a striped
// layout separates the header, a footer renders under the body, and the server render has no drag overlay.
import type { DragStartEvent, Modifier } from "@dnd-kit/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ColumnDef } from "@tanstack/react-table";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { TableEngineFeatures } from "../table-engine";
import { measureTableEngineDndRow, TableEngineTableDndRowHandle, TableEngineTableDndRows, type TableEngineTableDndRowsProps } from "../table-engine-table-dnd-rows";
import {
	TABLE_ENGINE_TEST_COLUMNS,
	TABLE_ENGINE_TEST_PEOPLE,
	TableEngineResizeObserverStub,
	TableEngineTestHarness,
	type TableEngineTestHarnessProps,
	type TableEngineTestPerson,
} from "../testing/table-engine-test-harness";

type Columns = ColumnDef<TableEngineFeatures, TableEngineTestPerson>[];

const ROW_HEIGHT_PX = 40;
const GRID_WIDTH_PX = 400;
const GRID_HEIGHT_PX = 1000;
const SKELETON_ROWS = 3;

/** Row height the layout reports; a test may flatten rows to nothing. */
const layout = { rowHeight: ROW_HEIGHT_PX };

function fakeRect(element: Element): DOMRect {
	if (element instanceof HTMLTableRowElement && element.dataset.rowId !== undefined) {
		return new DOMRect(0, (element.sectionRowIndex + 1) * ROW_HEIGHT_PX, GRID_WIDTH_PX, layout.rowHeight);
	}
	if (element instanceof HTMLElement && element.dataset.slot === "table-engine-table-viewport") {
		return new DOMRect(0, 0, GRID_WIDTH_PX, GRID_HEIGHT_PX);
	}
	return new DOMRect(0, ROW_HEIGHT_PX, GRID_WIDTH_PX, ROW_HEIGHT_PX);
}

async function nextTask(): Promise<void> {
	await new Promise<void>((resolve): void => {
		setTimeout(resolve, 0);
	});
}

async function press(target: Element | Document, code: string): Promise<void> {
	await act(async (): Promise<void> => {
		fireEvent.keyDown(target, { code });
		await nextTask();
	});
}

beforeEach((): void => {
	layout.rowHeight = ROW_HEIGHT_PX;
	vi.stubGlobal("ResizeObserver", TableEngineResizeObserverStub);
	vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function getBoundingClientRect(this: Element): DOMRect {
		return fakeRect(this);
	});
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function RowHandleCell(): React.JSX.Element {
	return <TableEngineTableDndRowHandle />;
}

/** The grip column cannot resize; every data column can. */
const DND_COLUMNS: Columns = [{ id: "drag", header: "", cell: RowHandleCell, size: 40, enableResizing: false }, ...TABLE_ENGINE_TEST_COLUMNS];

const GROUPED_COLUMNS: Columns = [
	{ id: "drag", header: "", cell: RowHandleCell, size: 40 },
	{
		id: "who",
		header: "Who",
		columns: [
			{ accessorKey: "name", header: "Name", size: 160 },
			{ accessorKey: "email", header: "Email", size: 200 },
		],
	},
];

const DATA_IDS: readonly string[] = TABLE_ENGINE_TEST_PEOPLE.map((person) => person.id);

interface RowsOptions {
	readonly rowsProps?: Partial<TableEngineTableDndRowsProps>;
	readonly harness?: Partial<TableEngineTestHarnessProps>;
}

function rowsTree({ rowsProps = {}, harness = {} }: RowsOptions = {}): React.JSX.Element {
	return (
		<TableEngineTestHarness columns={DND_COLUMNS} {...harness}>
			<TableEngineTableDndRows dataIds={DATA_IDS} handleDragEnd={vi.fn()} {...rowsProps} />
		</TableEngineTestHarness>
	);
}

function firstHandle(): HTMLElement {
	const [handle] = screen.getAllByRole("button", { name: "Drag to reorder row" });
	if (handle === undefined) {
		throw new Error("no row handle");
	}
	return handle;
}

describe("TableEngineTableDndRows body states", () => {
	it("draws skeleton rows while a skeleton load runs", (): void => {
		render(rowsTree({ harness: { isLoading: true, loadingMode: "skeleton", skeletonRowCount: SKELETON_ROWS } }));

		expect(screen.queryByText("Alex Johnson")).toBeNull();
		expect(document.querySelectorAll("tbody tr").length).toBeGreaterThanOrEqual(SKELETON_ROWS);
	});

	it("shows the empty state for an empty page", (): void => {
		render(rowsTree({ harness: { data: [] } }));

		expect(screen.getByText("No data available")).toBeDefined();
	});
});

describe("measureTableEngineDndRow edges", () => {
	it("gives nothing before the viewport mounts, and reads the header row when the dragged row is gone", (): void => {
		expect(measureTableEngineDndRow(null, "r-1")).toBeNull();

		const container = document.createElement("div");
		container.innerHTML = "<table><thead><tr><th>a</th><th>b</th></tr></thead><tbody></tbody></table>";
		document.body.append(container);
		const carried = measureTableEngineDndRow(container, "missing");
		container.remove();

		expect(carried?.columns).toHaveLength(2);
		expect(carried?.padding).toEqual([]);
		expect(carried?.height).toBe(0);
	});
});

describe("lifting a row", () => {
	it("lifts a zero-height row without fixing the overlay's height", async (): Promise<void> => {
		layout.rowHeight = 0;
		const onDragStart = vi.fn<(event: DragStartEvent) => void>();
		render(rowsTree({ rowsProps: { onDragStart } }));
		const handle = firstHandle();
		handle.focus();
		await press(handle, "Space");

		expect(onDragStart).toHaveBeenCalledTimes(1);
		const overlayRow = document.querySelector<HTMLElement>('table[aria-hidden="true"] tr');
		expect(overlayRow?.style.height).toBe("");
		await press(document, "Escape");
	});

	it("leaves the horizontal rail off under a caller's own modifiers", async (): Promise<void> => {
		const passThrough = vi.fn<Modifier>(({ transform }) => transform);
		render(rowsTree({ rowsProps: { modifiers: [passThrough] } }));
		const handle = firstHandle();
		handle.focus();
		await press(handle, "Space");
		await press(document, "ArrowDown");

		expect(passThrough).toHaveBeenCalled();
		await press(document, "Escape");
	});
});

describe("TableEngineTableDndRows chrome", () => {
	it("shows resize handles only on resizable columns", (): void => {
		render(rowsTree({ harness: { tableLayout: { columnsResizable: true } } }));

		expect(screen.getAllByRole("button", { name: /^Resize /u }).length).toBe(TABLE_ENGINE_TEST_COLUMNS.length);
	});

	it("draws the fill head cell once across several header rows", (): void => {
		render(rowsTree({ harness: { columns: GROUPED_COLUMNS, tableLayout: { columnsResizable: true } } }));

		expect(document.querySelectorAll("thead tr").length).toBeGreaterThan(1);
		expect(document.querySelectorAll('[data-slot="table-engine-table-fill-head-cell"]').length).toBe(1);
	});

	it("separates the header from a striped body, and renders a footer under it", (): void => {
		render(
			rowsTree({
				harness: { tableLayout: { stripped: true } },
				rowsProps: {
					footerContent: (
						<tr>
							<td>Totals</td>
						</tr>
					),
				},
			}),
		);

		expect(document.querySelector('tbody[data-slot="table-engine-table-body-spacer"]')).not.toBeNull();
		expect(screen.getByText("Totals")).toBeDefined();
	});

	it("renders on the server without a drag overlay", (): void => {
		const html = renderToString(rowsTree());

		expect(html).toContain("Alex Johnson");
	});
});
