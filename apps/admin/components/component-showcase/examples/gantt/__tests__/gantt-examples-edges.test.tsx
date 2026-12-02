// @vitest-environment jsdom
// The gantt examples' own wiring: the schedule hint turns an empty row into a bar (and offers no second one), a row
// dragged by its grip is reordered, a dragged bar is re-dated onto working days while an arrow-key move is left alone,
// the status report appends rows, and the roadmap schedules every backlog initiative.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { GanttResource } from "@workspace/ui/components/gantt/gantt-types";
import { cancelActiveGanttGestures } from "@workspace/ui/components/gantt/gantt-dnd";
import { stubGanttBrowserApis } from "@workspace/ui/testing/gantt-testing";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Gantt1Example } from "@/components/component-showcase/examples/gantt/gantt-1";
import { Gantt2Example } from "@/components/component-showcase/examples/gantt/gantt-2";
import { Gantt3Example } from "@/components/component-showcase/examples/gantt/gantt-3";
import { Gantt4Example } from "@/components/component-showcase/examples/gantt/gantt-4";
import { appendChild, Gantt5Example, ownerInitials } from "@/components/component-showcase/examples/gantt/gantt-5";
import { Gantt8Example } from "@/components/component-showcase/examples/gantt/gantt-8";

/** Every element lays out 700px wide and one row tall, so a pointer's x maps onto the visible axis. */
const TRACK_PX = 700;
const ROW_PX = 40;
/** Grip rows stack by their index inside a pane this tall. */
const PANE_PX = 400;
const POINTER_ID = 7;
/** Far enough to start a bar drag (the gantt activates at 5px) and to cross several days on the axis. */
const DRAG_PX = 200;
/** The bar the drag grabs starts this far along the stubbed axis. */
const GRAB_X = 100;

/** Rows stacked by their index (for the reorder grip); everything else one wide row. */
function stackedLayout(this: Element): DOMRect {
	const index = this.getAttribute("data-gantt-row-index");
	if (index !== null) {
		return new DOMRect(0, Number(index) * ROW_PX, PANE_PX, ROW_PX);
	}
	return new DOMRect(0, 0, TRACK_PX, ROW_PX);
}

beforeEach((): void => {
	stubGanttBrowserApis();
	vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(stackedLayout);
});

afterEach((): void => {
	cancelActiveGanttGestures();
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function track(rowId: string): HTMLElement {
	const row = document.querySelector<HTMLElement>(`[data-gantt-row-id="${rowId}"][data-gantt-row]`);
	if (row === null) {
		throw new Error(`no ${rowId} track`);
	}
	return row;
}

function hintTile(): HTMLElement | null {
	return document.querySelector<HTMLElement>("[data-slot=gantt-schedule-hint-tile]");
}

function hover(rowId: string): void {
	act((): void => {
		fireEvent.pointerMove(track(rowId), { pointerType: "mouse", clientX: TRACK_PX / 4, clientY: ROW_PX / 2 });
	});
}

describe("the gantt examples' wiring", (): void => {
	it("schedules an empty row from the hint, then offers that row no second slot", (): void => {
		render(<Gantt1Example />, { wrapper: UiKitTestProviders });
		expect(screen.queryByRole("button", { name: /^Marketing site,/u })).toBeNull();

		hover("marketing-site");
		const tile = hintTile();
		if (tile === null) {
			throw new Error("no schedule hint");
		}
		act((): void => {
			fireEvent.pointerDown(tile, { pointerType: "mouse", button: 0 });
			fireEvent.click(tile);
		});

		expect(screen.getByRole("button", { name: /^Marketing site,/u })).toBeTruthy();
		hover("marketing-site");
		expect(hintTile()).toBeNull();
	});

	it("reorders a row dragged by its grip", (): void => {
		render(<Gantt2Example />, { wrapper: UiKitTestProviders });
		const order = (): readonly string[] => screen.getAllByRole("treeitem").map((row: HTMLElement): string => row.getAttribute("aria-label") ?? row.textContent);
		const before = order();
		const [grip] = screen.getAllByRole("button", { name: "Reorder" });
		if (grip === undefined) {
			throw new Error("no reorder grip");
		}

		act((): void => {
			fireEvent.pointerDown(grip, { pointerId: POINTER_ID, button: 0, clientY: ROW_PX / 2, pointerType: "mouse" });
		});
		act((): void => {
			window.dispatchEvent(new PointerEvent("pointermove", { pointerId: POINTER_ID, clientY: PANE_PX - 1 }));
			window.dispatchEvent(new PointerEvent("pointermove", { pointerId: POINTER_ID, clientY: PANE_PX }));
		});
		act((): void => {
			window.dispatchEvent(new PointerEvent("pointerup", { pointerId: POINTER_ID }));
		});

		expect(order()).not.toEqual(before);
	});

	it("re-dates a dragged bar onto working days and says so, but leaves an arrow-key move unannounced", (): void => {
		// Only the axis is laid out here, as in the kit's own drag test: the bar's rows keep jsdom's empty boxes.
		vi.restoreAllMocks();
		render(<Gantt8Example />, { wrapper: UiKitTestProviders });
		const axis = document.querySelector<HTMLElement>("[data-gantt-axis]");
		if (axis === null) {
			throw new Error("no axis");
		}
		vi.spyOn(axis, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, TRACK_PX, ROW_PX));
		const status = screen.getByRole("status");
		const intro = status.textContent;
		fireEvent.keyDown(screen.getByRole("button", { name: /Scope review/u }), { key: "ArrowRight" });
		expect(status.textContent).toBe(intro);

		// The keyed move redraws the bar, so the drag grabs the fresh node.
		const bar = screen.getByRole("button", { name: /Scope review/u });
		act((): void => {
			fireEvent.pointerDown(bar, { pointerId: POINTER_ID, button: 0, clientX: GRAB_X, clientY: ROW_PX / 2, pointerType: "mouse" });
			fireEvent.pointerMove(window, { pointerId: POINTER_ID, clientX: GRAB_X + DRAG_PX, clientY: ROW_PX / 2 });
		});
		expect(document.querySelector("[data-slot=gantt-drag-ghost]")).not.toBeNull();
		act((): void => {
			fireEvent.pointerUp(window, { pointerId: POINTER_ID, clientX: GRAB_X + DRAG_PX, clientY: ROW_PX / 2 });
		});

		expect(status.textContent).toMatch(/^Scope review: .+ working days?$/u);
	});

	it("schedules each backlog initiative once, then disables the button", (): void => {
		render(<Gantt3Example />, { wrapper: UiKitTestProviders });
		const add = screen.getByRole("button", { name: "Add to roadmap" });

		fireEvent.click(add);
		fireEvent.click(add);
		fireEvent.click(add);

		expect(add).toHaveProperty("disabled", true);
	});

	it("adds assignments round the team", (): void => {
		render(<Gantt4Example />, { wrapper: UiKitTestProviders });
		const add = screen.getByRole("button", { name: "Add assignment" });

		fireEvent.click(add);
		fireEvent.click(add);

		expect(screen.getAllByRole("button", { name: /Bug triage|Code review/u }).length).toBeGreaterThan(0);
	});

	it("appends a task row to the status report", (): void => {
		render(<Gantt5Example />, { wrapper: UiKitTestProviders });

		fireEvent.click(screen.getByRole("button", { name: /Add task/u }));

		expect(screen.getAllByText("New task 1").length).toBeGreaterThan(0);
	});
});

describe("the status report helpers", (): void => {
	it("reads initials from one name, two names, or none", (): void => {
		expect(ownerInitials("Ada Lovelace")).toBe("AL");
		expect(ownerInitials("Unassigned")).toBe("UN");
		expect(ownerInitials("   ")).toBe("?");
	});

	it("starts the children of a group that had none", (): void => {
		const resources: readonly GanttResource[] = [
			{ id: "empty", title: "Empty" },
			{ id: "other", title: "Other" },
		];
		const child: GanttResource = { id: "new", title: "New" };

		expect(appendChild(resources, "empty", child)).toEqual([
			{ id: "empty", title: "Empty", children: [child] },
			{ id: "other", title: "Other" },
		]);
	});
});
