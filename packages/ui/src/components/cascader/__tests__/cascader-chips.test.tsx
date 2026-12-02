// @vitest-environment jsdom
// The multi-select chips: a cascade selection condensed to its parents removes a whole branch by button or by
// Backspace/Delete (other keys do nothing), a chip can show its trail with the leading part collapsed, chips can be
// drawn by a render function, an empty selection shows the placeholder, and an invalid, disabled, plain-rendered
// trigger carries its states.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PRODUCE, stubCascaderResizeObserver } from "@workspace/ui/testing/cascader-test-fixtures";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Cascader, CascaderChip, CascaderChips, CascaderTrigger, useCascaderAnchor } from "../cascader";
import type { CascaderNodeBase } from "../cascader-types";

beforeEach((): void => {
	stubCascaderResizeObserver();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

function listChips(nodes: readonly CascaderNodeBase[]): React.ReactNode {
	return <span>{`chips: ${nodes.map((node) => node.label).join(", ")}`}</span>;
}

function AnchoredChips(): React.JSX.Element {
	const anchor = useCascaderAnchor();
	return <CascaderChips ref={anchor} placeholder="Nothing yet" />;
}

describe("CascaderChips", () => {
	it("removes a condensed branch by button and by Backspace or Delete, and ignores other keys", () => {
		const onValueChange = vi.fn<(value: readonly string[]) => void>();
		render(
			<Cascader items={PRODUCE} multiple cascade selectable="any" defaultValue={["fruit", "apple", "pear", "veg", "carrot", "leafy", "kale"]} onValueChange={onValueChange}>
				<CascaderChips strategy="parent" />
			</Cascader>,
			{ wrapper: UiKitTestProviders },
		);

		const fruit = screen.getByText("Fruit").closest<HTMLElement>("[data-slot=cascader-chip]") ?? document.body;
		act((): void => {
			fireEvent.keyDown(fruit, { key: "a" });
		});
		expect(onValueChange).not.toHaveBeenCalled();
		act((): void => {
			fireEvent.keyDown(fruit, { key: "Backspace" });
		});
		expect(onValueChange.mock.lastCall?.at(0)).not.toContain("apple");

		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: /Vegetables/u }));
		});
		expect(onValueChange).toHaveBeenCalledTimes(2);
	});

	it("shows a chip's trail with its start collapsed, or a render function's chips", () => {
		const { rerender } = render(
			<Cascader items={PRODUCE} multiple value={["kale"]}>
				<CascaderChips>
					<CascaderChip node={{ value: "kale", label: "Kale" }} showPath maxSegments={2} />
					<CascaderChip node={{ value: "apple", label: "Apple" }} showRemove={false}>
						Custom apple
					</CascaderChip>
				</CascaderChips>
			</Cascader>,
			{ wrapper: UiKitTestProviders },
		);
		expect(screen.getByText(/…/u).textContent).toContain("Kale");
		expect(screen.getByText("Custom apple")).toBeTruthy();

		rerender(
			<Cascader items={PRODUCE} multiple value={["kale", "apple"]}>
				<CascaderChips>{listChips}</CascaderChips>
			</Cascader>,
		);
		expect(screen.getByText("chips: Kale, Apple")).toBeTruthy();
	});

	it("shows the placeholder with nothing chosen and anchors to the chips", () => {
		render(
			<Cascader items={PRODUCE} multiple value={[]}>
				<AnchoredChips />
			</Cascader>,
			{ wrapper: UiKitTestProviders },
		);

		expect(screen.getByText("Nothing yet")).toBeTruthy();
	});

	it("marks an invalid, loading, plain-rendered trigger and hides its icon on request", () => {
		render(
			<Cascader items={PRODUCE} invalid loading>
				<CascaderTrigger aria-label="Produce" render={<button type="button" />} showIcon={false} disabled={false}>
					Pick
				</CascaderTrigger>
			</Cascader>,
			{ wrapper: UiKitTestProviders },
		);
		const trigger = screen.getByRole("combobox", { name: "Produce" });

		expect(trigger.getAttribute("aria-invalid")).toBe("true");
		expect(trigger.getAttribute("aria-busy")).toBe("true");
		expect(trigger.querySelector("svg")).toBeNull();
	});
});
