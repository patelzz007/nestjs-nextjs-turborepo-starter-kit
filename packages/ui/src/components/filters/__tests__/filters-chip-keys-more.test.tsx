// @vitest-environment jsdom
// More of the chip row from the keyboard. Left to right, Alt with the backward arrow moves a chip back one place and
// Home focuses the first chip. Backspace removes a chip and hands focus to the neighbour taking its place. A disabled
// bar is drawn dimmed and refuses removal.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createFilterQuery, createFilterRule } from "../filters-query";
import { FiltersHarness, stubFiltersDom } from "@workspace/ui/testing/filters-test-utils";
import type { FilterChangeDetails, FilterQuery } from "../filters-types";

const OPEN_STATUS = createFilterRule({ id: "s", path: ["status"], operator: "is", value: "open" });
const NAMED = createFilterRule({ id: "n", path: ["name"], operator: "contains", value: "al" });
const TWO_RULES = createFilterQuery([OPEN_STATUS, NAMED]);

type ChangeSpy = (query: FilterQuery, details: FilterChangeDetails) => void;

function chips(): HTMLElement[] {
	return Array.from(document.querySelectorAll<HTMLElement>('[data-slot="filter-chip"]'));
}

function chipAt(position: number): HTMLElement {
	return chips().at(position) ?? document.body;
}

function press(target: HTMLElement, key: string, init: { readonly altKey?: boolean } = {}): void {
	act((): void => {
		fireEvent.keyDown(target, { key, ...init });
	});
}

const frames: FrameRequestCallback[] = [];

function queueFrame(callback: FrameRequestCallback): number {
	frames.push(callback);
	return frames.length;
}

/** Runs the queued frames after React has committed the removal, as a real frame would. */
function flushFrames(): void {
	act((): void => {
		for (const frame of frames.splice(0)) {
			frame(performance.now());
		}
	});
}

beforeEach((): void => {
	stubFiltersDom();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("Filters chip row keys, left to right", () => {
	it("moves a chip back with Alt and the backward arrow, and Home focuses the first", () => {
		const onChange = vi.fn<ChangeSpy>();
		render(<FiltersHarness initialQuery={TWO_RULES} onChange={onChange} />);

		press(chipAt(1), "ArrowLeft", { altKey: true });
		expect(onChange.mock.lastCall?.at(1)).toMatchObject({ reason: "reorder" });
		expect(chipAt(0).dataset.ruleId).toBe("n");

		press(chipAt(1), "Home");
		expect(document.activeElement).toBe(chipAt(0));
	});

	it("removes a chip on Backspace and focuses the neighbour taking its place", () => {
		vi.stubGlobal("requestAnimationFrame", queueFrame);
		const onChange = vi.fn<ChangeSpy>();
		render(<FiltersHarness initialQuery={TWO_RULES} onChange={onChange} />);

		press(chipAt(0), "Backspace");
		flushFrames();
		expect(onChange.mock.lastCall?.at(1)).toMatchObject({ reason: "remove" });
		expect(chips()).toHaveLength(1);
		expect(document.activeElement).toBe(chipAt(0));
	});
});

describe("Filters disabled", () => {
	it("is drawn dimmed and refuses removal", () => {
		const onChange = vi.fn<ChangeSpy>();
		const { container } = render(<FiltersHarness initialQuery={TWO_RULES} onChange={onChange} disabled />);

		expect(container.querySelector(".opacity-50")).not.toBeNull();
		press(chipAt(0), "Delete");
		expect(onChange).not.toHaveBeenCalled();
	});
});
