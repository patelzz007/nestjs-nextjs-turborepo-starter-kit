// @vitest-environment jsdom
// Every stepper example, walked end to end on a row too narrow for its steps: forward until it can go no further,
// back to the start, then each step focused in turn. The examples bring the current (or focused) step back into
// view when it is clipped, and move focus to the partner button when the pressed one disables itself at either end.
import { format } from "node:util";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import type * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ALL_FEATURE_EXAMPLES, ALL_GUIDELINE_EXAMPLES } from "@/components/component-showcase/generated/examples";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

/** Buttons that move a stepper forward. */
const FORWARD = /^(?:next|continue|finish|complete|submit|confirm)\b/iu;
/** Buttons that move a stepper back. */
const BACKWARD = /^(?:previous|back|prev)\b/iu;
/** More presses than any example has steps: the walk stops once its button disables or disappears. */
const MAX_WALK = 24;

/** The row the steps sit in, as wide as this… */
const ROW_WIDTH = 100;
/** …while every step lies past its right edge, so each one is clipped. */
const CLIPPED_STEP_LEFT = 400;
const STEP_WIDTH = 120;
const BOX_HEIGHT = 36;

/** A layout jsdom cannot give: steps (tabs) far past the right edge of everything else. */
function narrowRowLayout(this: Element): DOMRect {
	return this.getAttribute("role") === "tab" ? new DOMRect(CLIPPED_STEP_LEFT, 0, STEP_WIDTH, BOX_HEIGHT) : new DOMRect(0, 0, ROW_WIDTH, BOX_HEIGHT);
}

/** One argument of a `console.error` call. */
type LoggedPart = string | number | boolean | bigint | symbol | object | null | undefined;

const EXAMPLES: readonly [string, React.ComponentType][] = [
	...(ALL_FEATURE_EXAMPLES.get("stepper") ?? []).map((example): [string, React.ComponentType] => [example.label, example.component]),
	...(ALL_GUIDELINE_EXAMPLES.get("stepper") ?? []).map((example): [string, React.ComponentType] => [example.file, example.component]),
];

/** Presses the first enabled button whose name matches `name` until there is none, at most MAX_WALK times. */
function walk(name: RegExp): number {
	let presses = 0;
	for (; presses < MAX_WALK; presses += 1) {
		const button = screen.queryAllByRole("button", { name }).find((candidate: HTMLElement): boolean => !candidate.hasAttribute("disabled"));
		if (button === undefined) {
			break;
		}
		act((): void => {
			button.focus();
		});
		fireEvent.click(button);
	}
	return presses;
}

describe("every stepper example, walked", () => {
	installJsdomUiShims();
	let logged: string[] = [];

	beforeEach((): void => {
		logged = [];
		vi.spyOn(console, "error").mockImplementation((...parts: readonly LoggedPart[]): void => {
			logged.push(format(...parts));
		});
		vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(narrowRowLayout);
	});

	afterEach((): void => {
		cleanup();
		vi.restoreAllMocks();
	});

	it("has examples to walk", () => {
		expect(EXAMPLES.length).toBeGreaterThan(0);
	});

	it.each(EXAMPLES)("%s goes to either end and reveals each step", (_name: string, Example: React.ComponentType): void => {
		const { container } = render(<Example />, { wrapper: UiKitTestProviders });

		walk(FORWARD);
		walk(BACKWARD);
		for (const tab of screen.queryAllByRole("tab")) {
			act((): void => {
				tab.focus();
			});
			fireEvent.click(tab);
		}

		expect(container.childElementCount).toBeGreaterThan(0);
		expect(logged).toEqual([]);
	});
});
