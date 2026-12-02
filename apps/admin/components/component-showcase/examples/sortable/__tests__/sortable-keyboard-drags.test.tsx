// @vitest-environment jsdom
// Sortable examples moved with the keyboard: the nested option groups reorder a group and a value inside one and say
// so, and the optimistic list keeps a saved move and puts a failed one back.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Toaster } from "@workspace/ui/components/toast";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import type * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Sortable1Example } from "@/components/component-showcase/examples/sortable/sortable-1";
import { Sortable2Example } from "@/components/component-showcase/examples/sortable/sortable-2";
import { Sortable3Example } from "@/components/component-showcase/examples/sortable/sortable-3";
import { Sortable8Example } from "@/components/component-showcase/examples/sortable/sortable-8";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

const ROW_HEIGHT = 40;
const ROW_WIDTH = 300;
const SAVE_LATENCY_MS = 700;
/** `Math.random()` answers that make the simulated save fail, then succeed. */
const FAILS = 0;
const SUCCEEDS = 0.9;

/** Each sortable item one row below its previous sibling. */
function stubStackedLayout(): void {
	vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function stubRect(this: HTMLElement): DOMRect {
		const item = this.closest<HTMLElement>("[data-slot=sortable-item]");
		if (item === null) {
			return new DOMRect(0, 0, ROW_WIDTH, ROW_HEIGHT * 10);
		}
		const siblings = Array.from(item.parentElement?.children ?? []);
		return new DOMRect(0, ROW_HEIGHT * siblings.indexOf(item), ROW_WIDTH, ROW_HEIGHT);
	});
}

async function settle(ms = 0): Promise<void> {
	await act(async (): Promise<void> => {
		await vi.advanceTimersByTimeAsync(ms);
	});
}

async function keyboardDrag(handle: HTMLElement): Promise<void> {
	fireEvent.keyDown(handle, { key: " ", code: "Space" });
	await settle();
	fireEvent.keyDown(document, { key: "ArrowDown", code: "ArrowDown" });
	await settle();
	fireEvent.keyDown(document, { key: " ", code: "Space" });
	await settle();
}

function handleFor(text: string): HTMLElement {
	const item = screen.getByText(text).closest<HTMLElement>("[data-slot=sortable-item]");
	const handle = item?.querySelector<HTMLElement>("[data-slot=sortable-item-handle]");
	if (handle === null || handle === undefined) {
		throw new Error(`no handle for ${text}`);
	}
	return handle;
}

function renderWithToaster(example: React.JSX.Element): void {
	render(
		<>
			{example}
			<Toaster />
		</>,
		{ wrapper: UiKitTestProviders },
	);
}

describe("sortable keyboard drags", (): void => {
	installJsdomUiShims();

	beforeEach((): void => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		stubStackedLayout();
	});

	afterEach((): void => {
		cleanup();
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it("reorders a nested value and a whole group, and names the new order", async (): Promise<void> => {
		renderWithToaster(<Sortable3Example />);
		const [firstGroupHandle] = Array.from(document.querySelectorAll<HTMLElement>("[data-slot=sortable-item-handle]"));
		const firstValue = document.querySelector<HTMLElement>("[data-slot=sortable-item] [data-slot=sortable-item] [data-slot=sortable-item-handle]");

		if (firstValue !== null) {
			await keyboardDrag(firstValue);
		}
		expect(screen.getByText("Values reordered successfully!")).toBeTruthy();

		if (firstGroupHandle !== undefined) {
			await keyboardDrag(firstGroupHandle);
		}
		expect(screen.getByText("Option groups reordered successfully!")).toBeTruthy();
	});

	it.each([
		{ name: "media list", Example: Sortable1Example, toast: "Items reordered successfully!" },
		{ name: "grid", Example: Sortable2Example, toast: "Grid items reordered successfully!" },
	])("names the new order after a keyboard move in the $name", async ({ Example, toast }): Promise<void> => {
		renderWithToaster(<Example />);
		const [firstHandle] = Array.from(document.querySelectorAll<HTMLElement>("[data-slot=sortable-item-handle]"));
		if (firstHandle === undefined) {
			throw new Error("no sortable handle");
		}

		await keyboardDrag(firstHandle);

		expect(screen.getByText(toast)).toBeTruthy();
	});

	it("keeps a move whose save succeeds", async (): Promise<void> => {
		vi.spyOn(Math, "random").mockReturnValue(SUCCEEDS);
		renderWithToaster(<Sortable8Example />);
		const [firstTitle] = Array.from(document.querySelectorAll<HTMLElement>("[data-slot=sortable-item] .truncate"));
		const title = firstTitle?.textContent ?? "";

		await keyboardDrag(handleFor(title));
		await settle(SAVE_LATENCY_MS);

		expect(screen.getByText(new RegExp(`^Saved "${title}" at position`, "u"))).toBeTruthy();
	});

	it("puts a move back when its save fails", async (): Promise<void> => {
		vi.spyOn(Math, "random").mockReturnValue(FAILS);
		renderWithToaster(<Sortable8Example />);
		const before = Array.from(document.querySelectorAll<HTMLElement>("[data-slot=sortable-item] .truncate"), (node: HTMLElement): string => node.textContent);
		const [firstTitle] = before;

		await keyboardDrag(handleFor(firstTitle ?? ""));
		await settle(SAVE_LATENCY_MS);

		expect(screen.getByText("Could not save the new order. Restored.")).toBeTruthy();
		expect(Array.from(document.querySelectorAll<HTMLElement>("[data-slot=sortable-item] .truncate"), (node: HTMLElement): string => node.textContent)).toEqual(before);
	});
});
