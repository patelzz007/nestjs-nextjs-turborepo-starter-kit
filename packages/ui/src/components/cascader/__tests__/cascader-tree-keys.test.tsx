// @vitest-environment jsdom
// The tree's level keys from the search field. Right opens a closed branch, then steps onto its first child; Left
// steps from a child to its parent, then closes it; on a leaf Right does nothing. With text in the field the keys
// move the caret until it reaches the field's edge, and a key the consumer already handled is left alone. Right to
// left, the keys mirror. Tab with a modifier is the browser's.
import { DirectionProvider } from "@base-ui/react/direction-provider";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { openPicker, PRODUCE, ProducePicker, pressKey, searchField, stubCascaderResizeObserver } from "@workspace/ui/testing/cascader-test-fixtures";

beforeEach((): void => {
	stubCascaderResizeObserver();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

/** The tree row the keyboard is on. */
function highlightedName(): string {
	const id = searchField().getAttribute("aria-activedescendant");
	const row = id === null ? null : document.getElementById(id);
	return row?.querySelector("span.truncate")?.textContent ?? "";
}

describe("tree level keys", () => {
	it("opens, enters, leaves and closes branches, and does nothing on a leaf", (): void => {
		const onExpandedChange = vi.fn<(expanded: readonly string[]) => void>();
		render(<ProducePicker items={PRODUCE} mode="tree" onExpandedChange={onExpandedChange} />, { wrapper: UiKitTestProviders });
		openPicker();

		pressKey("ArrowDown");
		expect(highlightedName()).toBe("Fruit");
		pressKey("ArrowRight");
		expect(onExpandedChange).toHaveBeenLastCalledWith(["fruit"]);
		pressKey("ArrowRight");
		expect(highlightedName()).toBe("Apple");
		pressKey("ArrowRight");
		expect(highlightedName()).toBe("Apple");

		pressKey("ArrowLeft");
		expect(highlightedName()).toBe("Fruit");
		pressKey("ArrowLeft");
		expect(onExpandedChange).toHaveBeenLastCalledWith([]);
		// A root row has no parent to step to.
		pressKey("ArrowLeft");
		expect(highlightedName()).toBe("Fruit");
	});

	it("leaves the keys to the caret until it reaches the field's edge, and skips a key the consumer handled", (): void => {
		const onExpandedChange = vi.fn<(expanded: readonly string[]) => void>();
		render(<ProducePicker items={PRODUCE} mode="tree" onExpandedChange={onExpandedChange} />, { wrapper: UiKitTestProviders });
		openPicker();
		const field = searchField();
		act((): void => {
			fireEvent.change(field, { target: { value: "ve" } });
		});
		pressKey("ArrowDown");

		// Caret at the start: Right moves the caret, not the tree.
		if (field instanceof HTMLInputElement) {
			field.setSelectionRange(0, 0);
		}
		pressKey("ArrowRight");
		expect(onExpandedChange).not.toHaveBeenCalled();

		const handled = new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true });
		handled.preventDefault();
		act((): void => {
			field.dispatchEvent(handled);
		});
		expect(onExpandedChange).not.toHaveBeenCalled();
	});

	it("mirrors the level keys right to left", (): void => {
		const onExpandedChange = vi.fn<(expanded: readonly string[]) => void>();
		// The popup is portalled out of any `dir` wrapper, so the direction comes from the provider.
		render(
			<DirectionProvider direction="rtl">
				<ProducePicker items={PRODUCE} mode="tree" onExpandedChange={onExpandedChange} />
			</DirectionProvider>,
			{ wrapper: UiKitTestProviders },
		);
		openPicker();

		pressKey("ArrowDown");
		pressKey("ArrowLeft");
		expect(onExpandedChange).toHaveBeenLastCalledWith(["fruit"]);
		pressKey("ArrowRight");
		expect(onExpandedChange).toHaveBeenLastCalledWith([]);
	});

	it("leaves a Tab with a modifier to the browser", (): void => {
		render(<ProducePicker items={PRODUCE} mode="tree" />, { wrapper: UiKitTestProviders });
		openPicker();

		for (const modifier of [{ altKey: true }, { ctrlKey: true }, { metaKey: true }]) {
			const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true, ...modifier });
			act((): void => {
				searchField().dispatchEvent(tab);
			});
			expect(tab.defaultPrevented).toBe(false);
		}
		expect(screen.getByRole("tree")).toBeTruthy();
	});
});
