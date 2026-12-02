// @vitest-environment jsdom
// Every signature-pad example, signed: a stroke drawn with a mouse, a pen and a finger on each drawing area, then
// every control pressed (save, export, download, clear, undo, redo, accept) with time to finish what it started.
// The examples read the strokes back, export them as images and readouts; each must keep drawing throughout, and
// nothing may log a React error.
import { format } from "node:util";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import type * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ALL_FEATURE_EXAMPLES, ALL_GUIDELINE_EXAMPLES } from "@/components/component-showcase/generated/examples";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

/** The pointers a person signs with, each drawing its own stroke. */
const POINTERS: readonly string[] = ["mouse", "pen", "touch"];
/** The points of one stroke, left to right with a dip, in the area's coordinates. */
const STROKE: readonly (readonly [number, number])[] = [
	[10, 20],
	[40, 35],
	[80, 25],
	[120, 40],
];
/** Time for a frame to paint and for what a press started (an export, a saved notice). */
const SETTLE_MS = 2_000;
/** More controls than an example has. */
const MAX_PRESSES = 24;

/** One argument of a `console.error` call. */
type LoggedPart = string | number | boolean | bigint | symbol | object | null | undefined;

const EXAMPLES: readonly [string, React.ComponentType][] = [
	...(ALL_FEATURE_EXAMPLES.get("signature-pad") ?? []).map((example): [string, React.ComponentType] => [example.label, example.component]),
	...(ALL_GUIDELINE_EXAMPLES.get("signature-pad") ?? []).map((example): [string, React.ComponentType] => [example.file, example.component]),
];

async function passTime(ms: number): Promise<void> {
	await act(async (): Promise<void> => {
		await vi.advanceTimersByTimeAsync(ms);
	});
}

/** Draws one stroke with `pointerType` on `area`. */
async function sign(area: HTMLElement, pointerType: string, pointerId: number): Promise<void> {
	const [first, ...rest] = STROKE;
	if (first === undefined) {
		return;
	}
	const [startX, startY] = first;
	const pointer = { pointerId, pointerType, isPrimary: true, button: 0, pressure: 0.6 };
	fireEvent.pointerDown(area, { ...pointer, clientX: startX, clientY: startY });
	for (const [clientX, clientY] of rest) {
		fireEvent.pointerMove(area, { ...pointer, clientX, clientY });
	}
	fireEvent.pointerUp(area, { ...pointer, clientX: 0, clientY: 0 });
	await passTime(SETTLE_MS);
}

describe("every signature-pad example, signed", () => {
	installJsdomUiShims();
	let logged: string[] = [];

	beforeEach((): void => {
		logged = [];
		vi.spyOn(console, "error").mockImplementation((...parts: readonly LoggedPart[]): void => {
			logged.push(format(...parts));
		});
		vi.useFakeTimers();
	});

	afterEach((): void => {
		cleanup();
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it("has examples to sign", () => {
		expect(EXAMPLES.length).toBeGreaterThan(0);
	});

	it.each(EXAMPLES)(
		"%s takes a signature from every pointer and every control",
		async (_name: string, Example: React.ComponentType): Promise<void> => {
			const { container } = render(<Example />, { wrapper: UiKitTestProviders });

			for (const area of screen.queryAllByRole("application")) {
				for (const [index, pointerType] of POINTERS.entries()) {
					await sign(area, pointerType, index + 1);
				}
			}
			// Each control is pressed on a signed pad: Clear empties it, and Save, export and accept need ink.
			for (let step = 0; step < MAX_PRESSES; step += 1) {
				for (const area of screen.queryAllByRole("application")) {
					await sign(area, "mouse", POINTERS.length + step + 1);
				}
				const button = screen
					.queryAllByRole("button")
					.filter((candidate: HTMLElement): boolean => !candidate.hasAttribute("disabled"))
					.at(step);
				if (button === undefined) {
					break;
				}
				fireEvent.click(button);
				await passTime(SETTLE_MS);
			}
			fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

			expect(container.childElementCount).toBeGreaterThan(0);
			expect(logged).toEqual([]);
		},
		30_000,
	);
});
