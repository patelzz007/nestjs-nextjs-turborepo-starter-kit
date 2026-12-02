// @vitest-environment jsdom
// The optimistic kanban example: a card moved into the next column, or a column moved past its neighbour, is saved
// after a delay; a failed save puts the board back as it was, a successful one keeps the move.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Toaster } from "@workspace/ui/components/toast";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";
import { Kanban6Example } from "@/components/component-showcase/examples/kanban/kanban-6";

const COLUMN_ORDER: readonly string[] = ["todo", "inProgress", "done"];
const COLUMN_STRIDE = 300;
const COLUMN_WIDTH = 200;
const ROW_HEIGHT = 40;
const SAVE_LATENCY_MS = 700;
/** `Math.random()` answers that make the simulated save fail, then succeed. */
const FAILS = 0;
const SUCCEEDS = 0.9;

/** Columns side by side, cards stacked under each column's header. */
function stubBoardLayout(): void {
	vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function stubRect(this: HTMLElement): DOMRect {
		const column = this.closest<HTMLElement>("[data-slot=kanban-column]");
		const left = Math.max(COLUMN_ORDER.indexOf(column?.dataset.value ?? ""), 0) * COLUMN_STRIDE;
		const item = this.closest<HTMLElement>("[data-slot=kanban-item]");
		if (item === null) {
			return new DOMRect(left, 0, COLUMN_WIDTH, 400);
		}
		const siblings = Array.from(column?.querySelectorAll<HTMLElement>("[data-slot=kanban-item]") ?? []);
		return new DOMRect(left, ROW_HEIGHT * (siblings.indexOf(item) + 1), COLUMN_WIDTH, ROW_HEIGHT);
	});
}

async function settle(ms = 0): Promise<void> {
	await act(async (): Promise<void> => {
		await vi.advanceTimersByTimeAsync(ms);
	});
}

async function keyboardDrag(handle: HTMLElement, arrow: string): Promise<void> {
	fireEvent.keyDown(handle, { key: " ", code: "Space" });
	await settle();
	fireEvent.keyDown(document, { key: arrow, code: arrow });
	await settle();
	fireEvent.keyDown(document, { key: " ", code: "Space" });
	await settle();
}

function cardHandle(title: string): HTMLElement {
	return screen.getByText(title).closest<HTMLElement>("[data-slot=kanban-item-handle]") ?? document.body;
}

function columnOf(title: string): string | undefined {
	return screen.getByText(title).closest<HTMLElement>("[data-slot=kanban-column]")?.dataset.value;
}

describe("Kanban6Example", (): void => {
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

	function renderBoard(): void {
		render(
			<>
				<Kanban6Example />
				<Toaster />
			</>,
			{ wrapper: UiKitTestProviders },
		);
	}

	it("puts a card back when the save fails", async (): Promise<void> => {
		vi.spyOn(Math, "random").mockReturnValue(FAILS);
		renderBoard();

		await keyboardDrag(cardHandle("Add authentication"), "ArrowRight");
		await settle(SAVE_LATENCY_MS);

		expect(columnOf("Add authentication")).toBe("todo");
		expect(screen.getByText("Could not save. Board restored.")).toBeTruthy();
	});

	it("keeps a moved column when the save succeeds", async (): Promise<void> => {
		vi.spyOn(Math, "random").mockReturnValue(SUCCEEDS);
		renderBoard();
		const [firstColumnHandle] = screen.getAllByRole("button", { name: "Drag column" });

		if (firstColumnHandle !== undefined) {
			await keyboardDrag(firstColumnHandle, "ArrowRight");
		}
		await settle(SAVE_LATENCY_MS);

		expect(screen.getByText('Reordered "To Do"')).toBeTruthy();
	});
});
