// @vitest-environment jsdom
// Column resize's quieter touch and sizing paths. A touch that starts with no touch held still drags from the changed
// touch, and cancelable moves and ends are kept from scrolling the page. A touch with no position starts nothing; an
// end for some other finger is ignored until the gesture is cancelled. Delta bounds skip unsized and unknown columns,
// and an absorber the drag never drew stays at nothing as the dragged column grows.
import { act, cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it } from "vitest";

import type { TableEngineTableInstance } from "../table-engine";
import { TableEngineTable } from "../table-engine-table";
import { drawnResizeWidths, getResizeDeltaBounds } from "../table-engine-table-resize";
import { TableEngineTestHarness, type TableEngineTestPerson } from "../testing/table-engine-test-harness";

/** The Name column's starting width (its `size` in the test columns). */
const NAME_PX = 160;
const DRAG_PX = 60;
const OTHER_FINGER = 7;
const UNSIZED_PX = 0;

afterEach((): void => {
	cleanup();
});

interface TouchPointStub {
	readonly identifier: number;
	readonly clientX: number;
}

function touchList(...points: readonly TouchPointStub[]): { readonly length: number; readonly item: (index: number) => TouchPointStub | null } {
	return { length: points.length, item: (index: number): TouchPointStub | null => points.at(index) ?? null };
}

type TouchType = "touchStart" | "touchMove" | "touchEnd" | "touchCancel";

function touch(type: TouchType, target: Element | Document, touches: readonly TouchPointStub[], changed: readonly TouchPointStub[]): Event {
	const event = createEvent[type](target, { cancelable: true });
	Object.defineProperty(event, "touches", { value: touchList(...touches) });
	Object.defineProperty(event, "changedTouches", { value: touchList(...changed) });
	act((): void => {
		fireEvent(target, event);
	});
	return event;
}

function renderResizable(): { readonly width: () => number; readonly table: () => TableEngineTableInstance<TableEngineTestPerson> } {
	let live: TableEngineTableInstance<TableEngineTestPerson> | null = null;
	render(
		<TableEngineTestHarness tableLayout={{ columnsResizable: true, columnsResizeMode: "onChange" }}>
			{(table): React.ReactNode => {
				live = table;
				return <TableEngineTable />;
			}}
		</TableEngineTestHarness>,
	);
	const table = (): TableEngineTableInstance<TableEngineTestPerson> => {
		if (live === null) {
			throw new Error("grid never rendered");
		}
		return live;
	};
	return { table, width: (): number => table().getColumn("name")?.getSize() ?? Number.NaN };
}

function nameHandle(): HTMLElement {
	return screen.getByRole("button", { name: /^Resize .*Name/u });
}

describe("column resize by touch", () => {
	it("drags from the changed touch when none is held, keeping the page from scrolling", (): void => {
		const { width } = renderResizable();
		const start = { identifier: 1, clientX: NAME_PX };
		const moved = { identifier: 1, clientX: NAME_PX + DRAG_PX };
		touch("touchStart", nameHandle(), [], [start]);
		expect(touch("touchMove", document, [moved], [moved]).defaultPrevented).toBe(true);
		expect(touch("touchEnd", document, [], [moved]).defaultPrevented).toBe(true);
		expect(width()).toBe(NAME_PX + DRAG_PX);
	});

	it("starts nothing without a position, and ignores another finger's end until the gesture is cancelled", (): void => {
		const { width } = renderResizable();
		touch("touchStart", nameHandle(), [], []);
		touch("touchMove", document, [], [{ identifier: 1, clientX: NAME_PX + DRAG_PX }]);
		expect(width()).toBe(NAME_PX);

		const start = { identifier: 1, clientX: NAME_PX };
		const moved = { identifier: 1, clientX: NAME_PX + DRAG_PX };
		touch("touchStart", nameHandle(), [start], [start]);
		touch("touchMove", document, [moved], [moved]);
		touch("touchEnd", document, [moved], [{ identifier: OTHER_FINGER, clientX: NAME_PX }]);
		touch("touchCancel", document, [], []);
		expect(width()).toBe(NAME_PX + DRAG_PX);
	});
});

describe("resize sizing helpers", () => {
	it("bounds a drag only by the sized columns it knows", (): void => {
		const { table } = renderResizable();
		const unbounded = getResizeDeltaBounds(table(), []);
		expect(
			getResizeDeltaBounds(table(), [
				["name", UNSIZED_PX],
				["ghost", NAME_PX],
			]),
		).toEqual(unbounded);
	});

	it("keeps an absorber the drag never drew at nothing as the dragged column grows", (): void => {
		const widths = drawnResizeWidths({
			drawn: new Map([
				["name", NAME_PX],
				["email", NAME_PX],
			]),
			sizes: new Map([
				["name", NAME_PX],
				["email", DRAG_PX],
			]),
			dragged: ["name"],
			absorbers: ["email", "ghost"],
			delta: DRAG_PX,
		});
		expect(widths.get("ghost")).toBe(0);
		expect(widths.get("email")).toBe(NAME_PX - DRAG_PX);
	});
});
