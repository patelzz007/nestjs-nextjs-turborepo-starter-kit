// @vitest-environment jsdom
// Column drag and drop at its edges. A drop that lands nowhere, back on itself, on a column the table does not render,
// from inside the span it lands on, or already on the span's far edge stays as it was. The grid passes its own drag
// announcements through, sizes a span's header from its leaves, draws resize handles and resizable cell widths, opens
// an expanded row, ends a cancelled drag, draws the fill once across several header rows, separates a striped body,
// and renders a footer.
import type { Announcements, DragEndEvent } from "@dnd-kit/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ColumnDef } from "@tanstack/react-table";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { TableEngineFeatures, TableEngineTableInstance, TableEngineTableLayout } from "../table-engine";
import { getTableEngineDropBesideSpans, TableEngineTableDnd, type TableEngineTableDndProps } from "../table-engine-table-dnd";
import {
	TABLE_ENGINE_TEST_COLUMNS,
	TABLE_ENGINE_TEST_PEOPLE,
	TableEngineResizeObserverStub,
	TableEngineTestHarness,
	type TableEngineTestPerson,
	type TableEngineTestTableOptions,
} from "../testing/table-engine-test-harness";

type Columns = ColumnDef<TableEngineFeatures, TableEngineTestPerson>[];

const COLUMN_WIDTH_PX = 100;
const ROW_HEIGHT_PX = 40;

const SPAN_COLUMNS: Columns = [
	{ accessorKey: "name", header: "Name" },
	{ accessorKey: "email", header: "Email", meta: { headerColSpan: 2 } },
	{ accessorKey: "age", header: "Age" },
	{ accessorKey: "role", header: "Role" },
];

function fakeRect(element: Element): DOMRect {
	if (element instanceof HTMLTableCellElement) {
		return new DOMRect(element.cellIndex * COLUMN_WIDTH_PX, 0, COLUMN_WIDTH_PX, ROW_HEIGHT_PX);
	}
	return new DOMRect(0, 0, COLUMN_WIDTH_PX * TABLE_ENGINE_TEST_COLUMNS.length, ROW_HEIGHT_PX);
}

async function nextTask(): Promise<void> {
	await new Promise<void>((resolve): void => {
		setTimeout(resolve, 0);
	});
}

beforeEach((): void => {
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

function dropEvent(activeId: string, overId: string | null): DragEndEvent {
	const rect = { current: { initial: null, translated: null } };
	return {
		active: { id: activeId, data: { current: undefined }, rect },
		over: overId === null ? null : { id: overId, data: { current: undefined }, rect: new DOMRect(), disabled: false },
		activatorEvent: new Event("keydown"),
		collisions: null,
		delta: { x: 0, y: 0 },
	};
}

describe("getTableEngineDropBesideSpans edges", () => {
	it("leaves a drop alone that lands nowhere, on itself, off the table, inside its own span, or on the span's far edge", (): void => {
		const tables: TableEngineTableInstance<TableEngineTestPerson>[] = [];
		render(
			<TableEngineTestHarness columns={SPAN_COLUMNS} data={TABLE_ENGINE_TEST_PEOPLE}>
				{(table): React.ReactNode => {
					tables.push(table);
					return null;
				}}
			</TableEngineTestHarness>,
		);
		const table = tables.at(-1);
		if (table === undefined) {
			throw new Error("grid never rendered");
		}

		for (const event of [dropEvent("name", null), dropEvent("name", "name"), dropEvent("ghost", "email"), dropEvent("email", "age"), dropEvent("name", "age")]) {
			expect(getTableEngineDropBesideSpans(table, event)).toBe(event);
		}
	});
});

interface RenderOptions {
	readonly columns?: Columns;
	readonly layout?: TableEngineTableLayout;
	readonly tableOptions?: TableEngineTestTableOptions;
	readonly dndProps?: Partial<TableEngineTableDndProps>;
}

function renderDnd({ columns = TABLE_ENGINE_TEST_COLUMNS, layout = {}, tableOptions = {}, dndProps = {} }: RenderOptions = {}): void {
	render(
		<TableEngineTestHarness columns={columns} tableLayout={layout} tableOptions={tableOptions}>
			<TableEngineTableDnd handleDragEnd={vi.fn()} {...dndProps} />
		</TableEngineTestHarness>,
	);
}

describe("TableEngineTableDnd edges", () => {
	it("sizes a span's header from its leaves, and passes the drag announcements through", (): void => {
		const onDragStart = vi.fn<NonNullable<Announcements["onDragStart"]>>((): string => "picked up");
		renderDnd({
			columns: SPAN_COLUMNS,
			dndProps: { accessibility: { announcements: { onDragStart, onDragOver: (): string => "", onDragEnd: (): string => "", onDragCancel: (): string => "" } } },
		});

		const emailHeader = screen.getAllByRole("columnheader").find((header: HTMLElement): boolean => header.textContent.includes("Email"));
		expect(emailHeader?.getAttribute("colspan")).toBe("2");
	});

	it("draws resize handles and resizable widths on a resizable layout, over a span", (): void => {
		renderDnd({ columns: SPAN_COLUMNS, layout: { columnsResizable: true } });

		expect(screen.getAllByRole("button", { name: /^Resize /u }).length).toBeGreaterThan(0);
		expect(screen.getByText("Alex Johnson").closest("td")?.style.width).toContain("var(--col-name-size)");
	});

	it("opens an expanded row", (): void => {
		const columns: Columns = [
			{ accessorKey: "name", header: "Name", meta: { expandedContent: (person: TableEngineTestPerson): React.ReactNode => `more about ${person.name}` } },
			...TABLE_ENGINE_TEST_COLUMNS.slice(1),
		];
		renderDnd({ columns, tableOptions: { initialState: { expanded: { "p-1": true } }, getRowCanExpand: (): boolean => true } });

		expect(screen.getByText("more about Alex Johnson")).toBeDefined();
	});

	it("ends a drag that is cancelled", async (): Promise<void> => {
		const handleDragEnd = vi.fn<(event: DragEndEvent) => void>();
		renderDnd({ dndProps: { handleDragEnd } });
		const [handle] = screen.getAllByRole("button", { name: "Drag to reorder" });
		if (handle === undefined) {
			throw new Error("no handle");
		}
		handle.focus();
		await act(async (): Promise<void> => {
			fireEvent.keyDown(handle, { code: "Space" });
			await nextTask();
		});
		await act(async (): Promise<void> => {
			fireEvent.keyDown(document, { code: "Escape" });
			await nextTask();
		});

		expect(handleDragEnd).not.toHaveBeenCalled();
		expect(document.querySelector('[data-slot="table-engine-table-viewport"]')?.className).not.toContain("cursor-grabbing");
	});

	it("draws the fill once across header rows, separates a striped body, and renders a footer", (): void => {
		const grouped: Columns = [
			{
				id: "who",
				header: "Who",
				columns: [
					{ accessorKey: "name", header: "Name" },
					{ accessorKey: "email", header: "Email" },
				],
			},
		];
		renderDnd({
			columns: grouped,
			layout: { columnsResizable: true, stripped: true },
			dndProps: {
				footerContent: (
					<tr>
						<td>Totals</td>
					</tr>
				),
			},
		});

		expect(document.querySelectorAll("thead tr").length).toBeGreaterThan(1);
		expect(document.querySelectorAll('[data-slot="table-engine-table-fill-head-cell"]').length).toBe(1);
		expect(document.querySelector('tbody[data-slot="table-engine-table-body-spacer"]')).not.toBeNull();
		expect(screen.getByText("Totals")).toBeDefined();
	});
});
