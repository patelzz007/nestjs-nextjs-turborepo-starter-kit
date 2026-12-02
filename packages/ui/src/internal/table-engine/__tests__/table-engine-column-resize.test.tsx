// @vitest-environment jsdom
// Resizing a column by its header handle: a mouse drag widens it live (onChange) or once released (onEnd), a touch
// drag does the same, a right-click starts nothing, the arrow keys nudge it (mirrored right to left), and a
// double-click puts its size back.
import { act, cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { ColumnDef } from "@tanstack/react-table";

import type { TableEngineFeatures, TableEngineTableInstance } from "../table-engine";
import { TableEngineTable } from "../table-engine-table";
import { TableEngineTestHarness, type TableEngineTestPerson, type TableEngineTestTableOptions } from "../testing/table-engine-test-harness";

type ResizeMode = "onChange" | "onEnd";

/** Live resizing, and resizing applied once released. */
const RESIZE_MODES: readonly ResizeMode[] = ["onChange", "onEnd"];

/** The Name column's starting width (its `size` in the test columns). */
const NAME_PX = 160;
const DRAG_PX = 60;

afterEach((): void => {
	cleanup();
});

/** Mounts a resizable grid and hands back a reader of the Name column's width. */
function renderResizable(mode: ResizeMode, tableOptions: TableEngineTestTableOptions = {}): () => number {
	let live: TableEngineTableInstance<TableEngineTestPerson> | null = null;
	render(
		<TableEngineTestHarness tableLayout={{ columnsResizable: true, columnsResizeMode: mode }} tableOptions={tableOptions}>
			{(table): React.ReactNode => {
				live = table;
				return <TableEngineTable />;
			}}
		</TableEngineTestHarness>,
	);
	return (): number => live?.getColumn("name")?.getSize() ?? Number.NaN;
}

interface TouchPointStub {
	readonly identifier: number;
	readonly clientX: number;
}

/** A TouchList the way the browser hands it over: a length and `item()`, not an array. */
function touchList(...points: readonly TouchPointStub[]): { readonly length: number; readonly item: (index: number) => TouchPointStub | null } {
	return { length: points.length, item: (index: number): TouchPointStub | null => points.at(index) ?? null };
}

/** Fires a touch event carrying `touches` and `changedTouches` (jsdom has no `Touch` to build them from). */
function touch(type: "touchStart" | "touchMove" | "touchEnd", target: Element | Document, touches: readonly TouchPointStub[], changed: readonly TouchPointStub[]): void {
	const event = createEvent[type](target);
	Object.defineProperty(event, "touches", { value: touchList(...touches) });
	Object.defineProperty(event, "changedTouches", { value: touchList(...changed) });
	fireEvent(target, event);
}

function nameHandle(): HTMLElement {
	return screen.getByRole("button", { name: /^Resize .*Name/u });
}

describe("column resize by the header handle", () => {
	it.each(RESIZE_MODES)("widens the column by a mouse drag (%s)", (mode: ResizeMode) => {
		const width = renderResizable(mode);

		act((): void => {
			fireEvent.mouseDown(nameHandle(), { button: 0, clientX: NAME_PX });
		});
		act((): void => {
			fireEvent.mouseMove(document, { clientX: NAME_PX + DRAG_PX });
		});
		act((): void => {
			fireEvent.mouseUp(document, { clientX: NAME_PX + DRAG_PX });
		});

		expect(width()).toBe(NAME_PX + DRAG_PX);
	});

	it("starts nothing on a right-click", () => {
		const width = renderResizable("onChange");

		act((): void => {
			fireEvent.mouseDown(nameHandle(), { button: 2, clientX: NAME_PX });
			fireEvent.mouseMove(document, { clientX: NAME_PX + DRAG_PX });
			fireEvent.mouseUp(document, { clientX: NAME_PX + DRAG_PX });
		});

		expect(width()).toBe(NAME_PX);
	});

	it("widens the column by a touch drag", () => {
		const width = renderResizable("onChange");

		const start = { identifier: 1, clientX: NAME_PX };
		const moved = { identifier: 1, clientX: NAME_PX + DRAG_PX };
		act((): void => {
			touch("touchStart", nameHandle(), [start], [start]);
		});
		act((): void => {
			touch("touchMove", document, [moved], [moved]);
		});
		act((): void => {
			touch("touchEnd", document, [], [moved]);
		});

		expect(width()).toBe(NAME_PX + DRAG_PX);
	});

	it("nudges with the arrow keys, ignores other keys, and resets on a double-click", () => {
		const width = renderResizable("onEnd");

		fireEvent.keyDown(nameHandle(), { key: "ArrowRight" });
		const grown = width();
		expect(grown).toBeGreaterThan(NAME_PX);
		fireEvent.keyDown(nameHandle(), { key: "Enter" });
		expect(width()).toBe(grown);
		fireEvent.keyDown(nameHandle(), { key: "ArrowLeft" });
		fireEvent.keyDown(nameHandle(), { key: "ArrowLeft" });
		expect(width()).toBeLessThan(NAME_PX);

		fireEvent.doubleClick(nameHandle());
		expect(width()).toBe(NAME_PX);
	});

	it("mirrors the arrow keys right to left", () => {
		const width = renderResizable("onEnd", { columnResizeDirection: "rtl" });

		fireEvent.keyDown(nameHandle(), { key: "ArrowLeft" });

		expect(width()).toBeGreaterThan(NAME_PX);
	});
});

/** Name and Email under one "Person" group header, Name kept between 120px and 200px. */
const GROUPED_COLUMNS: ColumnDef<TableEngineFeatures, TableEngineTestPerson>[] = [
	{
		id: "person",
		header: "Person",
		columns: [
			{ accessorKey: "name", header: "Name", size: NAME_PX, minSize: 120, maxSize: 200 },
			{ accessorKey: "email", header: "Email", size: 200 },
		],
	},
	{ accessorKey: "age", header: "Age", size: 80 },
];

/** Mounts the grouped grid and hands back readers of the leaves' widths. */
function renderGrouped(mode: ResizeMode): { readonly name: () => number; readonly email: () => number } {
	let live: TableEngineTableInstance<TableEngineTestPerson> | null = null;
	render(
		<TableEngineTestHarness columns={GROUPED_COLUMNS} tableLayout={{ columnsResizable: true, columnsResizeMode: mode }}>
			{(table): React.ReactNode => {
				live = table;
				return <TableEngineTable />;
			}}
		</TableEngineTestHarness>,
	);
	return {
		name: (): number => live?.getColumn("name")?.getSize() ?? Number.NaN,
		email: (): number => live?.getColumn("email")?.getSize() ?? Number.NaN,
	};
}

function mouseDrag(handle: HTMLElement, by: number): void {
	act((): void => {
		fireEvent.mouseDown(handle, { button: 0, clientX: NAME_PX });
	});
	act((): void => {
		fireEvent.mouseMove(document, { clientX: NAME_PX + by });
	});
	act((): void => {
		fireEvent.mouseUp(document, { clientX: NAME_PX + by });
	});
}

describe("column resize across a group header, within each column's bounds", () => {
	it.each(RESIZE_MODES)("grows every leaf under a dragged group header, but no leaf past its maximum (%s)", (mode: ResizeMode) => {
		const widths = renderGrouped(mode);

		mouseDrag(screen.getByRole("button", { name: /^Resize .*Person/u }), DRAG_PX * 4);

		expect(widths.name()).toBeLessThanOrEqual(200);
		expect(widths.email()).toBeGreaterThan(200);
	});

	it.each(RESIZE_MODES)("stops a shrinking column at its minimum (%s)", (mode: ResizeMode) => {
		const widths = renderGrouped(mode);

		mouseDrag(nameHandle(), -DRAG_PX * 2);

		expect(widths.name()).toBe(120);
	});
});

describe("column resize touch edge cases", () => {
	it("starts nothing for a two-finger touch, and ignores a finger that did not start the drag", () => {
		const width = renderResizable("onChange");
		const first = { identifier: 1, clientX: NAME_PX };
		const second = { identifier: 2, clientX: NAME_PX + DRAG_PX };

		act((): void => {
			touch("touchStart", nameHandle(), [first, second], [first, second]);
			touch("touchMove", document, [second], [second]);
			touch("touchEnd", document, [], [second]);
		});
		expect(width()).toBe(NAME_PX);

		// One finger starts it; another finger's movement does not move the edge, and its own lift ends the drag.
		act((): void => {
			touch("touchStart", nameHandle(), [first], [first]);
		});
		act((): void => {
			touch("touchMove", document, [first, second], [second]);
		});
		act((): void => {
			touch("touchEnd", document, [second], [first]);
		});
		expect(width()).toBe(NAME_PX);
	});
});
