// @vitest-environment jsdom
// A live (onChange) drag in a container wider than the table. Dragging the last column has no column after it to take
// up the difference, so the sizes are written as dragged, with the spare width left to fill. An armed `meta.autoSize`
// column previews its reflow through the drag and adopts it on release. A group header follows its leaves live, in
// both drag paths. A touch move is kept from scrolling the page, and losing the window's focus ends the drag.
import { act, cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react";
import type { ColumnDef } from "@tanstack/react-table";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { TableEngineFeatures, TableEngineTableInstance } from "../table-engine";
import { TableEngineTable } from "../table-engine-table";
import { TABLE_ENGINE_TEST_COLUMNS, TableEngineTestHarness, type TableEngineTestPerson } from "../testing/table-engine-test-harness";

/** The container width jsdom is told about: wider than every column together. */
const CONTAINER_PX = 1000;
const DRAG_PX = 40;

beforeEach((): void => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(CONTAINER_PX);
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
});

type Columns = ColumnDef<TableEngineFeatures, TableEngineTestPerson>[];

const AUTO_SIZED: Columns = [
	{ accessorKey: "name", header: "Name", size: 160 },
	{ accessorKey: "email", header: "Email", size: 200, meta: { autoSize: true } },
	{ accessorKey: "role", header: "Role", size: 120 },
];

const GROUPED: Columns = [
	{
		id: "who",
		header: "Who",
		columns: [
			{ accessorKey: "name", header: "Name", size: 160 },
			{ accessorKey: "email", header: "Email", size: 200 },
		],
	},
	{ accessorKey: "role", header: "Role", size: 120 },
];

/** Mounts a live-resizing grid and hands back a reader of its column sizing. */
function renderLive(columns: Columns = TABLE_ENGINE_TEST_COLUMNS): () => Readonly<Record<string, number>> {
	let live: TableEngineTableInstance<TableEngineTestPerson> | null = null;
	render(
		<TableEngineTestHarness columns={columns} tableLayout={{ columnsResizable: true, columnsResizeMode: "onChange" }}>
			{(table): React.ReactNode => {
				live = table;
				return <TableEngineTable />;
			}}
		</TableEngineTestHarness>,
	);
	return (): Readonly<Record<string, number>> => live?.atoms.columnSizing.get() ?? {};
}

function handle(name: string): HTMLElement {
	return screen.getByRole("button", { name: new RegExp(`^Resize .*${name}`, "u") });
}

function table(): HTMLTableElement {
	const element = document.querySelector<HTMLTableElement>('table[data-slot="table-engine-table"]');
	if (element === null) {
		throw new Error("The grid's table is not mounted");
	}
	return element;
}

function drag(name: string, by: number): void {
	act((): void => {
		fireEvent.mouseDown(handle(name), { button: 0, clientX: 0 });
	});
	act((): void => {
		fireEvent.mouseMove(document, { clientX: by });
	});
	act((): void => {
		fireEvent.mouseUp(document, { clientX: by });
	});
}

describe("live column resize in a wide container", () => {
	it("writes the last column's size as dragged, leaving the spare width to fill", (): void => {
		const sizing = renderLive();
		act((): void => {
			fireEvent.mouseDown(handle("Role"), { button: 0, clientX: 0 });
		});
		act((): void => {
			fireEvent.mouseMove(document, { clientX: DRAG_PX });
		});
		expect(table().style.width).toMatch(/^calc\(/u);
		expect(table().style.getPropertyValue("--header-role-size")).toBe("160");
		act((): void => {
			fireEvent.mouseUp(document, { clientX: DRAG_PX });
		});
		expect(sizing().role).toBe(160);
	});

	it("previews an armed autoSize column's reflow through the drag and adopts it on release", (): void => {
		const sizing = renderLive(AUTO_SIZED);
		drag("Name", DRAG_PX);
		expect(sizing().name).toBe(200);
		expect(sizing().email).toBeDefined();
	});

	it("carries a group header along with its leaves", (): void => {
		renderLive(GROUPED);
		act((): void => {
			fireEvent.mouseDown(handle("Name"), { button: 0, clientX: 0 });
		});
		act((): void => {
			fireEvent.mouseMove(document, { clientX: DRAG_PX });
		});
		const groupVariables = [...table().style].filter((property: string): boolean => property.startsWith("--header-") && property.includes("who"));
		expect(groupVariables.length).toBeGreaterThan(0);
		act((): void => {
			fireEvent.mouseUp(document, { clientX: DRAG_PX });
		});

		// The last column has no columns after it: the plain path writes the group too.
		drag("Role", DRAG_PX);
		expect(table().style.width).toMatch(/^calc\(/u);
	});

	it("keeps a touch move from scrolling the page, and ends the drag when the window loses focus", (): void => {
		const sizing = renderLive();
		const point = { identifier: 3, clientX: 0 };
		const list = (...points: readonly (typeof point)[]): { readonly length: number; readonly item: (index: number) => typeof point | null } => ({
			length: points.length,
			item: (index: number): typeof point | null => points.at(index) ?? null,
		});
		act((): void => {
			const start = createEvent.touchStart(handle("Role"));
			Object.defineProperty(start, "touches", { value: list(point) });
			Object.defineProperty(start, "changedTouches", { value: list(point) });
			fireEvent(handle("Role"), start);
		});
		const move = createEvent.touchMove(document, { cancelable: true });
		const moved = { identifier: 3, clientX: DRAG_PX };
		Object.defineProperty(move, "touches", { value: list(moved) });
		Object.defineProperty(move, "changedTouches", { value: list(moved) });
		act((): void => {
			fireEvent(document, move);
		});
		expect(move.defaultPrevented).toBe(true);

		act((): void => {
			window.dispatchEvent(new Event("blur"));
		});
		expect(sizing().role).toBe(160);
		expect(document.body.style.cursor).toBe("");
	});
});
