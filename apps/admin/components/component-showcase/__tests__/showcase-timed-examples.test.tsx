// @vitest-environment jsdom
// The gallery's timed demos, run to their end: encodes, uploads, deploys, streamed messages and toasts that move on
// their own clock take minutes of it, longer than the sweep watches an example. Each example of a family that runs
// on timers is left to finish, has each of its controls pressed with time to finish what the press started, and is
// left to finish again. It must keep drawing throughout, and nothing may log a React error.
import { format } from "node:util";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import type * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ALL_FEATURE_EXAMPLES, ALL_GUIDELINE_EXAMPLES } from "@/components/component-showcase/generated/examples";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

/** The families whose demos run on timers. */
const TIMED_FAMILIES: readonly string[] = ["trace", "data-table", "message-scroller", "toast", "progress", "code-block", "carousel", "file-upload"];
/** Longer than any demo's whole run (the slowest encodes for about a minute). */
const RUN_OUT_MS = 180_000;
/** Time for what one press started (a resend, a retry, a copy's check mark). */
const AFTER_PRESS_MS = 30_000;
/** More controls than a timed demo has. */
const MAX_PRESSES = 24;

/** One argument of a `console.error` call. */
type LoggedPart = string | number | boolean | bigint | symbol | object | null | undefined;

const EXAMPLES: readonly [string, React.ComponentType][] = TIMED_FAMILIES.flatMap((family: string): [string, React.ComponentType][] => [
	...(ALL_FEATURE_EXAMPLES.get(family) ?? []).map((example): [string, React.ComponentType] => [`${family} — ${example.label}`, example.component]),
	...(ALL_GUIDELINE_EXAMPLES.get(family) ?? []).map((example): [string, React.ComponentType] => [`${family} — ${example.file}`, example.component]),
]);

/**
 * How much time passes between renders. A demo's next tick is scheduled by the effect of its last render, so time
 * passes in steps, each settled inside `act`: one long jump would run only the timers already set.
 */
const TICK_MS = 500;

async function passTime(ms: number): Promise<void> {
	for (let elapsed = 0; elapsed < ms; elapsed += TICK_MS) {
		await act(async (): Promise<void> => {
			await vi.advanceTimersByTimeAsync(TICK_MS);
		});
	}
}

describe("the gallery's timed demos, run to their end", () => {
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

	it("has timed demos to run", () => {
		expect(EXAMPLES.length).toBeGreaterThan(0);
	});

	it.each(EXAMPLES)(
		"%s runs to its end through every control",
		async (_name: string, Example: React.ComponentType): Promise<void> => {
			const { container } = render(<Example />, { wrapper: UiKitTestProviders });

			await passTime(RUN_OUT_MS);
			for (let step = 0; step < MAX_PRESSES; step += 1) {
				const button = screen
					.queryAllByRole("button")
					.filter((candidate: HTMLElement): boolean => !candidate.hasAttribute("disabled"))
					.at(step);
				if (button === undefined) {
					break;
				}
				fireEvent.click(button);
				await passTime(AFTER_PRESS_MS);
			}
			await passTime(RUN_OUT_MS);

			expect(container.childElementCount).toBeGreaterThan(0);
			expect(logged).toEqual([]);
		},
		30_000,
	);
});
