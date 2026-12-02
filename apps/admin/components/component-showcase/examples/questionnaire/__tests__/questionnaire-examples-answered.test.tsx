// @vitest-environment jsdom
// Every questionnaire example, answered to the end: each question answered (a choice ticked, a note typed) and
// moved past with Next, an optional one skipped where Skip is offered, one step taken back, the answers submitted,
// and whatever the summary offers (Start over) pressed. The examples read the answers back into their summaries;
// each must keep drawing throughout, and nothing may log a React error.
import { format } from "node:util";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import type * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ALL_FEATURE_EXAMPLES, ALL_GUIDELINE_EXAMPLES } from "@/components/component-showcase/generated/examples";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

/** The buttons that move a questionnaire on: past a question, or to its end. */
const FORWARD = /^(?:next|continue|submit|send|finish|book|done|review)\b/iu;
/** The button that declines an optional question. */
const SKIP = /^skip\b/iu;
/** The button that goes back a question. */
const BACK = /^(?:previous|back)\b/iu;
/** What a reader writes into a question's text field. */
const NOTE = "Our custom fields from 2019";
/** More questions than any example asks, so a walk always reaches its end. */
const MAX_STEPS = 20;
/** Time for a step's transition and for what a submit started. */
const SETTLE_MS = 1_000;

/** One argument of a `console.error` call. */
type LoggedPart = string | number | boolean | bigint | symbol | object | null | undefined;

const EXAMPLES: readonly [string, React.ComponentType][] = [
	...(ALL_FEATURE_EXAMPLES.get("questionnaire") ?? []).map((example): [string, React.ComponentType] => [example.label, example.component]),
	...(ALL_GUIDELINE_EXAMPLES.get("questionnaire") ?? []).map((example): [string, React.ComponentType] => [example.file, example.component]),
];

async function passTime(ms: number): Promise<void> {
	await act(async (): Promise<void> => {
		await vi.advanceTimersByTimeAsync(ms);
	});
}

function enabled(elements: readonly HTMLElement[]): HTMLElement[] {
	return elements.filter((element: HTMLElement): boolean => !element.hasAttribute("disabled") && element.getAttribute("aria-disabled") !== "true");
}

/** Answers the question on screen: ticks its first choice that is not ticked yet, and writes a note in its text fields. */
function answer(): void {
	const choice = enabled([...screen.queryAllByRole("radio"), ...screen.queryAllByRole("checkbox")]).find(
		(candidate: HTMLElement): boolean => candidate.getAttribute("aria-checked") !== "true",
	);
	if (choice !== undefined) {
		fireEvent.click(choice);
	}
	for (const field of enabled(screen.queryAllByRole("textbox"))) {
		fireEvent.change(field, { target: { value: NOTE } });
	}
}

/** Walks the questionnaire to its end, skipping the first optional question when `skipOnce` and going back once. */
async function walk(skipOnce: boolean): Promise<void> {
	let skipped = !skipOnce;
	let wentBack = false;
	for (let step = 0; step < MAX_STEPS; step += 1) {
		const skip = enabled(screen.queryAllByRole("button", { name: SKIP })).at(0);
		if (!skipped && skip !== undefined) {
			skipped = true;
			fireEvent.click(skip);
			await passTime(SETTLE_MS);
			continue;
		}
		answer();
		// A labelled forward button first; otherwise the form's own submit, whatever the example calls it.
		const forward = enabled([...screen.queryAllByRole("button", { name: FORWARD }), ...document.querySelectorAll<HTMLElement>("form button[type=submit]")]).at(0);
		if (forward === undefined) {
			return;
		}
		fireEvent.click(forward);
		await passTime(SETTLE_MS);
		const back = enabled(screen.queryAllByRole("button", { name: BACK })).at(0);
		if (!wentBack && back !== undefined) {
			wentBack = true;
			fireEvent.click(back);
			await passTime(SETTLE_MS);
		}
	}
}

describe("every questionnaire example, answered to the end", () => {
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

	it("has examples to answer", () => {
		expect(EXAMPLES.length).toBeGreaterThan(0);
	});

	it.each(EXAMPLES)(
		"%s is answered, submitted and started over",
		async (_name: string, Example: React.ComponentType): Promise<void> => {
			const { container } = render(<Example />, { wrapper: UiKitTestProviders });

			await walk(false);
			for (const button of enabled(screen.queryAllByRole("button"))) {
				if (button.isConnected) {
					fireEvent.click(button);
					await passTime(SETTLE_MS);
				}
			}
			await walk(true);

			expect(container.childElementCount).toBeGreaterThan(0);
			expect(logged).toEqual([]);
		},
		30_000,
	);
});
