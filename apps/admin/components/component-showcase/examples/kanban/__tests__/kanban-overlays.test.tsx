// @vitest-environment jsdom
// The kanban overlays: kanban-2 lifts a copy of the card or the whole column while it is carried by the keyboard, and
// the guideline board can be drawn with whole-card handles and no screen-reader names.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Kanban2Example } from "@/components/component-showcase/examples/kanban/kanban-2";
import { GuidelineKanban } from "@/components/component-showcase/examples/kanban/kanban-guideline-sample";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

const COLUMN_ORDER: readonly string[] = ["backlog", "inProgress", "done"];
const COLUMN_STRIDE = 300;
const COLUMN_WIDTH = 200;
const COLUMN_HEIGHT = 400;
const ROW_HEIGHT = 40;

/** Columns side by side, cards stacked under each column's header. */
function stubBoardLayout(): void {
	vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function stubRect(this: HTMLElement): DOMRect {
		const column = this.closest<HTMLElement>("[data-slot=kanban-column]");
		const left = Math.max(COLUMN_ORDER.indexOf(column?.dataset.value ?? ""), 0) * COLUMN_STRIDE;
		const item = this.closest<HTMLElement>("[data-slot=kanban-item]");
		if (item === null) {
			return new DOMRect(left, 0, COLUMN_WIDTH, COLUMN_HEIGHT);
		}
		const siblings = Array.from(column?.querySelectorAll<HTMLElement>("[data-slot=kanban-item]") ?? []);
		return new DOMRect(left, ROW_HEIGHT * (siblings.indexOf(item) + 1), COLUMN_WIDTH, ROW_HEIGHT);
	});
}

async function settle(): Promise<void> {
	await act(async (): Promise<void> => {
		await vi.advanceTimersByTimeAsync(0);
	});
}

/** Picks `handle` up with Space and moves it one step right; the caller drops it. */
async function liftAndCarry(handle: HTMLElement): Promise<void> {
	fireEvent.keyDown(handle, { key: " ", code: "Space" });
	await settle();
	fireEvent.keyDown(document, { key: "ArrowRight", code: "ArrowRight" });
	await settle();
}

async function drop(): Promise<void> {
	fireEvent.keyDown(document, { key: " ", code: "Space" });
	await settle();
}

describe("the kanban overlays", (): void => {
	installJsdomUiShims();

	beforeEach((): void => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		stubBoardLayout();
	});

	afterEach((): void => {
		cleanup();
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it("lifts a copy of a carried card", async (): Promise<void> => {
		render(<Kanban2Example />, { wrapper: UiKitTestProviders });
		const handle = screen.getByText("Add authentication").closest<HTMLElement>("[data-slot=kanban-item-handle]");
		if (handle === null) {
			throw new Error("no card handle");
		}

		await liftAndCarry(handle);
		expect(screen.getAllByText("Add authentication").length).toBeGreaterThan(1);
		await drop();

		expect(screen.getAllByText("Add authentication")).toHaveLength(1);
	});

	it("lifts a copy of a carried column, cards and all", async (): Promise<void> => {
		render(<Kanban2Example />, { wrapper: UiKitTestProviders });
		const [columnHandle] = screen.getAllByRole("button", { name: "Drag column" });
		if (columnHandle === undefined) {
			throw new Error("no column handle");
		}

		await liftAndCarry(columnHandle);
		expect(screen.getAllByText("Add authentication").length).toBeGreaterThan(1);
		await drop();

		expect(screen.getAllByText("Add authentication")).toHaveLength(1);
	});

	it("draws whole-card handles without screen-reader names", (): void => {
		render(<GuidelineKanban named={false} grip={false} />, { wrapper: UiKitTestProviders });

		const handles = document.querySelectorAll("[data-slot=kanban-item-handle]");
		expect(handles.length).toBeGreaterThan(0);
		for (const handle of handles) {
			expect(handle.hasAttribute("aria-label")).toBe(false);
		}
	});
});
