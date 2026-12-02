// @vitest-environment jsdom
// The rows of a trail column (a column left of the active one, drawn as buttons). With branches that commit, a
// branch's chevron drills from the trail column's own depth, and the row press commits it. A disabled trail row and
// its chevron do nothing. A leaf in a trail column commits.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { CascaderColumns } from "../cascader-columns";
import { openPicker, optionNames, PRODUCE, ProducePicker, pressRow, stubCascaderResizeObserver } from "@workspace/ui/testing/cascader-test-fixtures";

const COLUMNS = <CascaderColumns />;

beforeEach((): void => {
	stubCascaderResizeObserver();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

function trailButton(name: RegExp): HTMLElement {
	return screen.getByRole("button", { name });
}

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

describe("trail column rows", (): void => {
	it("drills a committable branch from its chevron, commits it from the row, and leaves a disabled row alone", (): void => {
		const onValueChange = vi.fn();
		render(<ProducePicker items={PRODUCE} mode="columns" selectable="any" closeOnSelect={false} onValueChange={onValueChange} panelChildren={COLUMNS} />, {
			wrapper: UiKitTestProviders,
		});
		openPicker();
		click(part(screen.getByRole("option", { name: /Fruit/u }), "cascader-item-chevron"));
		expect(optionNames()).toContain("Apple");

		click(part(trailButton(/Vegetables/u), "cascader-item-chevron"));
		expect(optionNames()).toContain("Carrot");
		expect(onValueChange).not.toHaveBeenCalled();

		const herbs = trailButton(/Herbs/u);
		click(herbs);
		click(part(herbs, "cascader-item-chevron"));
		expect(optionNames()).toContain("Carrot");
		expect(onValueChange).not.toHaveBeenCalled();

		click(trailButton(/Fruit/u));
		expect(onValueChange).toHaveBeenCalledWith("fruit", expect.objectContaining({ reason: "select" }));
	});

	it("commits a leaf pressed in a trail column", (): void => {
		const onValueChange = vi.fn();
		render(<ProducePicker items={PRODUCE} mode="columns" closeOnSelect={false} onValueChange={onValueChange} panelChildren={COLUMNS} />, { wrapper: UiKitTestProviders });
		openPicker();
		pressRow(/Vegetables/u);
		pressRow(/Leafy/u);
		expect(optionNames()).toContain("Kale");

		click(trailButton(/Carrot/u));
		expect(onValueChange).toHaveBeenCalledWith("carrot", expect.objectContaining({ reason: "select" }));
	});
});
