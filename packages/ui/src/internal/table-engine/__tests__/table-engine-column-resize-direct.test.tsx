// @vitest-environment jsdom
// Starting a column resize from a caller's own element. A column that cannot resize starts nothing. A handle outside
// any header cell anchors the drag at the pointer. A live drag in a bare table (no viewport) draws sizes on the table
// alone, through both the drawn path (a column with columns after it) and the plain one (the last column); in a
// viewport whose width is not computed, the viewport keeps its width. A group header over the dragged last column
// follows its leaf in the plain path. A touch move from another finger moves nothing, and touch events that cannot be
// cancelled still drive the drag. `drawnResizeWidths` treats an unknown absorber as nothing while others shrink-fill.
import { act, cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react";
import type { ColumnDef } from "@tanstack/react-table";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { clampTableEngineColumnSize, type TableEngineAutoSizeController, type TableEngineFeatures, type TableEngineTableInstance } from "../table-engine";
import { TableEngineTable } from "../table-engine-table";
import { drawnResizeWidths, startTableEngineColumnResize } from "../table-engine-table-resize";
import { TABLE_ENGINE_TEST_COLUMNS, TableEngineTestHarness, type TableEngineTestPerson } from "../testing/table-engine-test-harness";

type Columns = ColumnDef<TableEngineFeatures, TableEngineTestPerson>[];
type Table = TableEngineTableInstance<TableEngineTestPerson>;
type Mount = "loose" | "table" | "viewport";

/** The container width the drawn path measures: wider than every column together. */
const CONTAINER_PX = 1000;
const DRAG_PX = 40;
const NAME_PX = 160;
const OTHER_FINGER = 7;

const AUTO_SIZE_OFF: TableEngineAutoSizeController = {
	apply: (): boolean => false,
	preview: (): null => null,
	adopt: (): void => {
		return;
	},
};

const UNRESIZABLE: Columns = [
	{ accessorKey: "name", header: "Name", size: NAME_PX, enableResizing: false },
	{ accessorKey: "email", header: "Email", size: 200 },
];

const GROUP_OVER_LAST: Columns = [
	{ accessorKey: "name", header: "Name", size: NAME_PX },
	{
		id: "who",
		header: "Who",
		columns: [
			{ accessorKey: "email", header: "Email", size: 200 },
			{ accessorKey: "role", header: "Role", size: 120 },
		],
	},
];

beforeEach((): void => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(CONTAINER_PX);
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
});

interface ProbeProps {
	readonly table: Table;
	readonly columnId: string;
	readonly mount: Mount;
	readonly onStarted: (stop: (() => void) | undefined) => void;
}

/** A grip wired straight to `startTableEngineColumnResize`, mounted loose, in a bare table, or in a viewport. */
function ResizeProbe({ table, columnId, mount, onStarted }: ProbeProps): React.JSX.Element {
	const header = table.getFlatHeaders().find((candidate) => candidate.column.id === columnId && candidate.subHeaders.length === 0);
	const handleMouseDown = React.useCallback(
		(event: React.MouseEvent<HTMLElement>): void => {
			if (header !== undefined) {
				onStarted(startTableEngineColumnResize(event, header, true, AUTO_SIZE_OFF));
			}
		},
		[header, onStarted],
	);
	const grip = (
		<button type="button" onMouseDown={handleMouseDown}>
			grip
		</button>
	);
	if (mount === "loose") {
		return grip;
	}
	const bareTable = (
		<table data-testid="probe-table">
			<thead>
				<tr>
					<th>{grip}</th>
				</tr>
			</thead>
		</table>
	);
	return mount === "table" ? (
		bareTable
	) : (
		<div data-slot="table-engine-table-viewport" data-testid="probe-viewport" style={{ width: "500px" }}>
			{bareTable}
		</div>
	);
}

interface Rendered {
	readonly table: () => Table;
	readonly started: () => (() => void) | undefined;
}

function renderProbe(columnId: string, mount: Mount, columns: Columns = TABLE_ENGINE_TEST_COLUMNS): Rendered {
	const tableRef: { current: Table | null } = { current: null };
	const startedRef: { current: (() => void) | undefined } = { current: undefined };
	function onStarted(stop: (() => void) | undefined): void {
		startedRef.current = stop;
	}
	render(
		<TableEngineTestHarness columns={columns} tableLayout={{ columnsResizable: true, columnsResizeMode: "onChange" }}>
			{(table: Table): React.ReactNode => {
				tableRef.current = table;
				return <ResizeProbe table={table} columnId={columnId} mount={mount} onStarted={onStarted} />;
			}}
		</TableEngineTestHarness>,
	);
	return {
		started: (): (() => void) | undefined => startedRef.current,
		table: (): Table => {
			if (tableRef.current === null) {
				throw new Error("grid never rendered");
			}
			return tableRef.current;
		},
	};
}

function mouseDrag(by: number): void {
	act((): void => {
		fireEvent.mouseDown(screen.getByRole("button", { name: "grip" }), { button: 0, clientX: 0 });
	});
	act((): void => {
		fireEvent.mouseMove(document, { clientX: by });
	});
	act((): void => {
		fireEvent.mouseUp(document, { clientX: by });
	});
}

function probeTable(): HTMLElement {
	return screen.getByTestId("probe-table");
}

describe("startTableEngineColumnResize from a caller's element", () => {
	it("starts nothing for a column that cannot resize", (): void => {
		const { started, table } = renderProbe("name", "loose", UNRESIZABLE);
		mouseDrag(DRAG_PX);

		expect(started()).toBeUndefined();
		expect(table().getColumn("name")?.getSize()).toBe(NAME_PX);
	});

	it("anchors a handle outside any header cell at the pointer and commits the drag", (): void => {
		const { started, table } = renderProbe("name", "loose");
		mouseDrag(DRAG_PX);

		expect(started()).toBeTypeOf("function");
		expect(table().getColumn("name")?.getSize()).toBe(NAME_PX + DRAG_PX);
	});

	it("draws a live drag on a bare table, through the drawn and the plain path", (): void => {
		renderProbe("name", "table");
		act((): void => {
			fireEvent.mouseDown(screen.getByRole("button", { name: "grip" }), { button: 0, clientX: 0 });
		});
		act((): void => {
			fireEvent.mouseMove(document, { clientX: DRAG_PX });
		});
		expect(probeTable().style.width).toMatch(/px$/u);
		act((): void => {
			fireEvent.mouseUp(document, { clientX: DRAG_PX });
		});
		cleanup();

		renderProbe("role", "table");
		act((): void => {
			fireEvent.mouseDown(screen.getByRole("button", { name: "grip" }), { button: 0, clientX: 0 });
		});
		act((): void => {
			fireEvent.mouseMove(document, { clientX: DRAG_PX });
		});
		expect(probeTable().style.width).toMatch(/^calc\(/u);
		act((): void => {
			fireEvent.mouseUp(document, { clientX: DRAG_PX });
		});
	});

	it("leaves a viewport's own width alone when it is not computed, in both paths", (): void => {
		renderProbe("name", "viewport");
		mouseDrag(DRAG_PX);
		expect(screen.getByTestId("probe-viewport").style.width).toBe("500px");
		cleanup();

		renderProbe("role", "viewport");
		mouseDrag(DRAG_PX);
		expect(screen.getByTestId("probe-viewport").style.width).toBe("500px");
	});

	it("carries a group header over the dragged last column in the plain path", (): void => {
		renderProbe("role", "table", GROUP_OVER_LAST);
		act((): void => {
			fireEvent.mouseDown(screen.getByRole("button", { name: "grip" }), { button: 0, clientX: 0 });
		});
		act((): void => {
			fireEvent.mouseMove(document, { clientX: DRAG_PX });
		});

		const groupVariables = [...probeTable().style].filter((property: string): boolean => property.startsWith("--header-") && property.includes("who"));
		expect(groupVariables.length).toBeGreaterThan(0);
		act((): void => {
			fireEvent.mouseUp(document, { clientX: DRAG_PX });
		});
	});
});

describe("an armed autoSize column inside a group", () => {
	it("sizes the group header from the auto-size preview while a sibling is dragged", (): void => {
		const groupedAutoSize: Columns = [
			{
				id: "who",
				header: "Who",
				columns: [
					{ accessorKey: "name", header: "Name", size: NAME_PX },
					{ accessorKey: "email", header: "Email", size: 200, meta: { autoSize: true } },
				],
			},
			{ accessorKey: "role", header: "Role", size: 120 },
		];
		render(
			<TableEngineTestHarness columns={groupedAutoSize} tableLayout={{ columnsResizable: true, columnsResizeMode: "onChange" }}>
				<TableEngineTable />
			</TableEngineTestHarness>,
		);
		act((): void => {
			fireEvent.mouseDown(screen.getByRole("button", { name: /^Resize .*Name/u }), { button: 0, clientX: 0 });
		});
		act((): void => {
			fireEvent.mouseMove(document, { clientX: DRAG_PX });
		});

		const table = document.querySelector<HTMLTableElement>('table[data-slot="table-engine-table"]');
		const groupVariables = [...(table?.style ?? [])].filter((property: string): boolean => property.startsWith("--header-") && property.includes("who"));
		expect(groupVariables.length).toBeGreaterThan(0);
		act((): void => {
			fireEvent.mouseUp(document, { clientX: DRAG_PX });
		});
	});
});

interface TouchPointStub {
	readonly identifier: number;
	readonly clientX: number;
}

function touchList(...points: readonly TouchPointStub[]): { readonly length: number; readonly item: (index: number) => TouchPointStub | null } {
	return { length: points.length, item: (index: number): TouchPointStub | null => points.at(index) ?? null };
}

type TouchType = "touchStart" | "touchMove" | "touchEnd";

function touch(type: TouchType, target: Element | Document, touches: readonly TouchPointStub[], changed: readonly TouchPointStub[], cancelable: boolean): Event {
	const event = createEvent[type](target, { cancelable });
	Object.defineProperty(event, "touches", { value: touchList(...touches) });
	Object.defineProperty(event, "changedTouches", { value: touchList(...changed) });
	act((): void => {
		fireEvent(target, event);
	});
	return event;
}

describe("column resize by touch, at its edges", () => {
	it("moves nothing for another finger, and still drags with events that cannot be cancelled", (): void => {
		const tableRef: { current: Table | null } = { current: null };
		render(
			<TableEngineTestHarness tableLayout={{ columnsResizable: true, columnsResizeMode: "onChange" }}>
				{(table: Table): React.ReactNode => {
					tableRef.current = table;
					return <TableEngineTable />;
				}}
			</TableEngineTestHarness>,
		);
		const handle = screen.getByRole("button", { name: /^Resize .*Name/u });
		const start = { identifier: 1, clientX: NAME_PX };
		const moved = { identifier: 1, clientX: NAME_PX + DRAG_PX };
		touch("touchStart", handle, [start], [start], true);
		touch("touchMove", document, [{ identifier: OTHER_FINGER, clientX: 0 }], [{ identifier: OTHER_FINGER, clientX: 0 }], true);
		expect(tableRef.current?.getColumn("name")?.getSize()).toBe(NAME_PX);

		expect(touch("touchMove", document, [moved], [moved], false).defaultPrevented).toBe(false);
		expect(touch("touchEnd", document, [], [moved], false).defaultPrevented).toBe(false);

		// The wide container sends this drag through the drawn path, where the spare width joins the dragged column.
		expect(tableRef.current?.getColumn("name")?.getSize()).toBeGreaterThan(NAME_PX);
	});
});

describe("clampTableEngineColumnSize", () => {
	it("holds a width inside set bounds and leaves unset ones open", (): void => {
		const MIN_PX = 50;
		const MAX_PX = 300;
		expect(clampTableEngineColumnSize(-DRAG_PX, {})).toBe(0);
		expect(clampTableEngineColumnSize(NAME_PX, {})).toBe(NAME_PX);
		expect(clampTableEngineColumnSize(DRAG_PX, { minSize: MIN_PX, maxSize: MAX_PX })).toBe(MIN_PX);
		expect(clampTableEngineColumnSize(CONTAINER_PX, { minSize: MIN_PX, maxSize: MAX_PX })).toBe(MAX_PX);
	});
});

describe("drawnResizeWidths with an unknown absorber", () => {
	it("treats the unknown absorber as nothing while the known one takes the room", (): void => {
		const drawn = new Map([
			["a", 100],
			["b", 100],
		]);
		const widths = drawnResizeWidths({ drawn, sizes: drawn, dragged: ["a"], absorbers: ["b", "ghost"], delta: -DRAG_PX });

		expect(widths.get("a")).toBe(100 - DRAG_PX);
		expect(widths.get("b")).toBe(100 + DRAG_PX);
		expect(widths.get("ghost")).toBe(0);
	});
});
