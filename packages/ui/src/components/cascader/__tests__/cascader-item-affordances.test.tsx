// @vitest-environment jsdom
// The row's affordances. In a tree whose branches commit, the expander opens and closes a branch while the row press
// commits it, and a disabled branch's expander opens nothing. In columns, a trail column's row drills from its own
// depth, its chevron drills a committable branch, a disabled row does nothing, and resting on a branch drills in
// after a delay (leaving first cancels it). Rows draw their icon and description.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { CASCADER_HOVER_EXPAND_DELAY_MS } from "../cascader-item";
import { openPicker, optionNames, PRODUCE, type Produce, ProducePicker, stubCascaderResizeObserver } from "@workspace/ui/testing/cascader-test-fixtures";
import type { CascaderNode } from "../cascader-types";

/** The produce tree with an icon and a description on its first branch. */
const DESCRIBED: readonly CascaderNode<Produce>[] = PRODUCE.map((node: CascaderNode<Produce>): CascaderNode<Produce> =>
	node.value === "fruit" ? { ...node, icon: <span>🍎</span>, description: "Sweet things" } : node,
);

beforeEach((): void => {
	stubCascaderResizeObserver();
});

afterEach((): void => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

function part(row: HTMLElement, slot: string): HTMLElement {
	const found = row.querySelector<HTMLElement>(`[data-slot="${slot}"]`);
	if (found === null) {
		throw new Error(`no ${slot}`);
	}
	return found;
}

function click(element: HTMLElement): void {
	act((): void => {
		fireEvent.pointerDown(element, { pointerType: "mouse" });
		fireEvent.mouseUp(element);
		fireEvent.click(element);
	});
}

describe("tree rows with committable branches", (): void => {
	it("opens and closes a branch from its expander, commits it from the row, and opens nothing on a disabled branch", (): void => {
		const onValueChange = vi.fn();
		const onExpandedChange = vi.fn();
		render(<ProducePicker items={DESCRIBED} mode="tree" selectable="any" closeOnSelect={false} onValueChange={onValueChange} onExpandedChange={onExpandedChange} />, {
			wrapper: UiKitTestProviders,
		});
		openPicker();
		const fruit = (): HTMLElement => screen.getByRole("treeitem", { name: /Fruit/u });
		expect(part(fruit(), "cascader-item-icon").textContent).toBe("🍎");
		expect(part(fruit(), "cascader-item-description").textContent).toBe("Sweet things");

		click(part(fruit(), "cascader-item-expander"));
		expect(onExpandedChange).toHaveBeenLastCalledWith(["fruit"]);
		click(part(fruit(), "cascader-item-expander"));
		expect(onExpandedChange).toHaveBeenLastCalledWith([]);
		expect(onValueChange).not.toHaveBeenCalled();

		click(fruit());
		expect(onValueChange).toHaveBeenCalledWith("fruit", expect.objectContaining({ reason: "select" }));

		onExpandedChange.mockClear();
		const herbs = screen.getByRole("treeitem", { name: /Herbs/u });
		click(part(herbs, "cascader-item-expander"));
		expect(onExpandedChange).not.toHaveBeenCalled();
	});
});

describe("column rows", (): void => {
	it("drills a committable branch from its chevron, and does nothing for a disabled row or its chevron", (): void => {
		const onValueChange = vi.fn();
		render(<ProducePicker items={PRODUCE} mode="columns" selectable="any" closeOnSelect={false} onValueChange={onValueChange} />, { wrapper: UiKitTestProviders });
		openPicker();

		const herbs = screen.getByRole("option", { name: /Herbs/u });
		click(part(herbs, "cascader-item-chevron"));
		click(herbs);
		expect(optionNames()).not.toContain("Basil");
		expect(onValueChange).not.toHaveBeenCalled();

		click(part(screen.getByRole("option", { name: /Vegetables/u }), "cascader-item-chevron"));
		expect(optionNames()).toContain("Carrot");
		expect(onValueChange).not.toHaveBeenCalled();
	});

	it("drills into a branch the pointer rests on, and not into one it left first", (): void => {
		vi.useFakeTimers();
		render(<ProducePicker items={PRODUCE} mode="columns" expandTrigger="hover" />, { wrapper: UiKitTestProviders });
		openPicker();
		const fruit = screen.getByRole("option", { name: /Fruit/u });
		const veg = screen.getByRole("option", { name: /Vegetables/u });

		act((): void => {
			fireEvent.pointerEnter(fruit);
			fireEvent.pointerLeave(fruit);
			fireEvent.pointerEnter(veg);
			fireEvent.pointerLeave(veg);
			vi.advanceTimersByTime(CASCADER_HOVER_EXPAND_DELAY_MS);
		});
		expect(optionNames()).not.toContain("Carrot");

		act((): void => {
			fireEvent.pointerEnter(veg);
			vi.advanceTimersByTime(CASCADER_HOVER_EXPAND_DELAY_MS);
		});
		expect(optionNames()).toContain("Carrot");
	});
});
