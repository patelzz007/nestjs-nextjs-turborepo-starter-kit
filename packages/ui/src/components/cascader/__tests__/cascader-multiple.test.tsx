// @vitest-environment jsdom
// Selecting many. Without cascade each leaf toggles on its own and a pick past `max` is refused with an
// announcement; with cascade a branch takes its whole subtree, a gesture that would pass `max` is refused whole, and
// a second press deselects the subtree, announcing how many values went with it.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { openPicker, PRODUCE, type Produce, ProducePicker, pressRow, stubCascaderResizeObserver } from "@workspace/ui/testing/cascader-test-fixtures";
import type { CascaderChangeDetails } from "../cascader-types";

type OnValues = (values: readonly string[], details: CascaderChangeDetails<Produce>) => void;

beforeEach((): void => {
	stubCascaderResizeObserver();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

function drillInto(name: RegExp): void {
	const row = screen.getByRole("option", { name });
	act((): void => {
		fireEvent.pointerDown(row, { pointerType: "mouse" });
		fireEvent.click(row);
	});
}

function status(): string {
	return Array.from(document.querySelectorAll('[role="status"]'), (node: Element): string => node.textContent).join(" ");
}

describe("multiple selection", () => {
	it("toggles leaves on their own, and refuses a pick past max with an announcement", (): void => {
		const onValueChange = vi.fn<OnValues>();
		render(<ProducePicker items={PRODUCE} multiple max={1} onValueChange={onValueChange} />, { wrapper: UiKitTestProviders });
		openPicker();
		drillInto(/Fruit/u);

		pressRow(/Apple/u);
		expect(onValueChange).toHaveBeenLastCalledWith(["apple"], expect.objectContaining({ reason: "select" }));
		pressRow(/Pear/u);
		expect(onValueChange).toHaveBeenCalledTimes(1);
		expect(status()).not.toBe("");

		pressRow(/Apple/u);
		expect(onValueChange).toHaveBeenLastCalledWith([], expect.objectContaining({ reason: "deselect" }));
	});

	it("takes a branch's subtree with cascade, refuses one that would pass max, and deselects it whole", (): void => {
		const onValueChange = vi.fn<OnValues>();
		const { rerender } = render(<ProducePicker items={PRODUCE} multiple cascade selectable="any" max={1} onValueChange={onValueChange} />, { wrapper: UiKitTestProviders });
		openPicker();

		pressRow(/Fruit/u);
		expect(onValueChange).not.toHaveBeenCalled();

		rerender(<ProducePicker items={PRODUCE} multiple cascade selectable="any" onValueChange={onValueChange} />);
		pressRow(/Fruit/u);
		expect(onValueChange.mock.lastCall?.at(0)).toEqual(expect.arrayContaining(["fruit", "apple", "pear"]));
		pressRow(/Fruit/u);
		expect(onValueChange).toHaveBeenLastCalledWith([], expect.objectContaining({ reason: "deselect" }));
	});
});
