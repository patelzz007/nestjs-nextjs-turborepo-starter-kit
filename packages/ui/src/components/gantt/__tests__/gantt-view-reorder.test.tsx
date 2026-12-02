// @vitest-environment jsdom
// Dragging a tree row by its grip: the drag carries a copy of the row, commits the drop as a reorder proposal (and
// announces it), hands a refused one to onResourceReorderReject, and leaves the order alone when cancelled with
// Escape or a cancelled pointer.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Gantt } from "../gantt";
import type { GanttResourceReorder } from "../gantt-types";
import { GanttView } from "../gantt-view";
import { GanttTestProviders, stubGanttBrowserApis, TEST_CLOCK, TEST_EVENTS, TEST_RESOURCES, TEST_TIME_ZONE, utc } from "@workspace/ui/testing/gantt-testing";

/** Each tree row is this tall, stacked from the top of the pane. */
const ROW_PX = 40;
const PANE_PX = 400;
const POINTER_ID = 7;

/** The layout jsdom cannot give: rows stacked by their index inside a 400px pane. */
function stackedRows(this: Element): DOMRect {
	const index = this instanceof HTMLElement ? this.dataset.ganttRowIndex : undefined;
	if (index !== undefined) {
		return new DOMRect(0, Number(index) * ROW_PX, PANE_PX, ROW_PX);
	}
	return new DOMRect(0, 0, PANE_PX, PANE_PX);
}

beforeEach((): void => {
	stubGanttBrowserApis();
	vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(stackedRows);
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

interface ReorderHandlers {
	readonly onResourceReorder: (proposal: GanttResourceReorder) => false | undefined;
	readonly onResourceReorderReject?: (proposal: GanttResourceReorder) => void;
	readonly canReorderResource?: (proposal: GanttResourceReorder) => boolean;
}

function renderGantt(handlers: ReorderHandlers): void {
	render(
		<Gantt
			defaultEvents={TEST_EVENTS}
			resources={TEST_RESOURCES}
			defaultScale="week"
			defaultDate={utc(2026, 2, 10)}
			timeZone={TEST_TIME_ZONE}
			clock={TEST_CLOCK}
			infiniteScroll={false}
			{...handlers}>
			<GanttView />
		</Gantt>,
		{ wrapper: GanttTestProviders },
	);
}

/** Grabs the first row's grip and carries it down to `toY`. */
function dragFirstRowTo(toY: number): void {
	const [grip] = screen.getAllByRole("button", { name: "Reorder" });
	if (grip === undefined) {
		throw new Error("no reorder grip");
	}
	act((): void => {
		fireEvent.pointerDown(grip, { pointerId: POINTER_ID, button: 0, clientY: ROW_PX / 2, pointerType: "mouse" });
	});
	act((): void => {
		window.dispatchEvent(new PointerEvent("pointermove", { pointerId: 99, clientY: toY }));
		window.dispatchEvent(new PointerEvent("pointermove", { pointerId: POINTER_ID, clientY: toY }));
		window.dispatchEvent(new PointerEvent("pointermove", { pointerId: POINTER_ID, clientY: toY + 1 }));
	});
}

function drop(type: "pointerup" | "pointercancel", pointerId: number = POINTER_ID): void {
	act((): void => {
		window.dispatchEvent(new PointerEvent(type, { pointerId }));
	});
}

describe("GanttView row reorder by drag", (): void => {
	it("carries a copy of the row and commits the drop as a reorder", (): void => {
		const onResourceReorder = vi.fn((): undefined => undefined);
		renderGantt({ onResourceReorder });

		dragFirstRowTo(PANE_PX - 1);
		expect(document.querySelector("[data-slot=gantt-drag-overlay]")).not.toBeNull();
		drop("pointerup", 99);
		expect(document.querySelector("[data-slot=gantt-drag-overlay]")).not.toBeNull();
		drop("pointerup");

		expect(document.querySelector("[data-slot=gantt-drag-overlay]")).toBeNull();
		expect(onResourceReorder).toHaveBeenCalledTimes(1);
		expect(document.body.style.cursor).toBe("");
	});

	it("hands a drop the consumer refuses to onResourceReorderReject", (): void => {
		const onResourceReorder = vi.fn((): undefined => undefined);
		const onResourceReorderReject = vi.fn<(proposal: GanttResourceReorder) => void>();
		renderGantt({ onResourceReorder, onResourceReorderReject, canReorderResource: (): boolean => false });

		dragFirstRowTo(PANE_PX - 1);
		expect(document.body.style.cursor).toBe("not-allowed");
		drop("pointerup");

		expect(onResourceReorder).not.toHaveBeenCalled();
		expect(onResourceReorderReject).toHaveBeenCalledTimes(1);
	});

	it("refuses a group dropped inside its own subtree, settles as the pointer rests, and starts nothing on a right press", (): void => {
		const onResourceReorder = vi.fn((_proposal: GanttResourceReorder): undefined => undefined);
		const onResourceReorderReject = vi.fn<(proposal: GanttResourceReorder) => void>();
		renderGantt({ onResourceReorder, onResourceReorderReject });

		const [grip] = screen.getAllByRole("button", { name: "Reorder" });
		if (grip === undefined) {
			throw new Error("no reorder grip");
		}
		act((): void => {
			fireEvent.pointerDown(grip, { pointerId: 3, button: 2, clientY: ROW_PX / 2, pointerType: "mouse" });
		});
		expect(document.querySelector("[data-slot=gantt-drag-overlay]")).toBeNull();

		// The Design group, carried into the gap between its own children, then once more inside the same gap.
		dragFirstRowTo(ROW_PX * 2 + 2);
		act((): void => {
			window.dispatchEvent(new PointerEvent("pointermove", { pointerId: POINTER_ID, clientY: ROW_PX * 2 + 3 }));
		});
		expect(document.body.style.cursor).toBe("not-allowed");
		drop("pointerup");
		expect(onResourceReorder).not.toHaveBeenCalled();
		expect(onResourceReorderReject).not.toHaveBeenCalled();
	});

	it("moves the last root row to the top", (): void => {
		const onResourceReorder = vi.fn((_proposal: GanttResourceReorder): undefined => undefined);
		renderGantt({ onResourceReorder });
		const grip = screen.getAllByRole("button", { name: "Reorder" }).at(-1);
		if (grip === undefined) {
			throw new Error("no reorder grip");
		}
		act((): void => {
			fireEvent.pointerDown(grip, { pointerId: POINTER_ID, button: 0, clientY: ROW_PX * 3 + ROW_PX / 2, pointerType: "mouse" });
		});
		act((): void => {
			window.dispatchEvent(new PointerEvent("pointermove", { pointerId: POINTER_ID, clientY: 5 }));
		});
		drop("pointerup");
		expect(onResourceReorder).toHaveBeenCalledWith(expect.objectContaining({ resourceId: "build", parentId: null, index: 0 }));
	});

	it("leaves the order alone when the drag is cancelled with Escape or a cancelled pointer", (): void => {
		const onResourceReorder = vi.fn((): undefined => undefined);
		renderGantt({ onResourceReorder });

		dragFirstRowTo(PANE_PX - 1);
		act((): void => {
			window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }));
			window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
		});
		dragFirstRowTo(PANE_PX - 1);
		drop("pointercancel", 99);
		drop("pointercancel");

		expect(onResourceReorder).not.toHaveBeenCalled();
		expect(document.querySelector("[data-slot=gantt-drag-overlay]")).toBeNull();
	});
});
