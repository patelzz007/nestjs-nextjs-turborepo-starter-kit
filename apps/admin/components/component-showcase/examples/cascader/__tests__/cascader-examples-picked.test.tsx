// @vitest-environment jsdom
// Every cascader example, used to the end: each cascader on the page is opened, its first row is pressed until a
// leaf is picked, and the popup is closed. What each example does with a pick (a summary, a badge, a log line) runs;
// each must keep drawing throughout, and nothing may log a React error.
import { format } from "node:util";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FEATURE_EXAMPLES as CASCADER_EXAMPLES } from "@/components/component-showcase/generated/examples/cascader";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

/** Deeper than any example's tree, so a walk always reaches a leaf or stops. */
const MAX_DEPTH = 6;
/** Time for a lazy branch to load and for a frame-deferred build. */
const SETTLE_MS = 1_000;

/** The examples' controls that take a pick away again: "Clear …", "Reset field", and a chip's "Remove …". */
const CLEARING_BUTTON_NAME = /^(?:Clear|Reset field|Remove )/u;

/** One argument of a `console.error` call. */
type LoggedPart = string | number | boolean | bigint | symbol | object | null | undefined;

async function settle(): Promise<void> {
	await act(async (): Promise<void> => {
		await vi.advanceTimersByTimeAsync(SETTLE_MS);
	});
}

/** Presses a row the way base-ui commits: a pointer press, then the click. */
function press(row: HTMLElement): void {
	act((): void => {
		fireEvent.pointerDown(row, { pointerType: "mouse" });
		fireEvent.click(row);
	});
}

/** Opens a cascader and walks its first enabled row down to a leaf. */
async function pickFirstLeaf(trigger: HTMLElement): Promise<void> {
	act((): void => {
		fireEvent.click(trigger);
	});
	await settle();
	for (let depth = 0; depth < MAX_DEPTH; depth += 1) {
		const row = screen.queryAllByRole("option").find((option: HTMLElement): boolean => option.getAttribute("aria-disabled") !== "true");
		if (row === undefined) {
			break;
		}
		press(row);
		await settle();
	}
	fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
	await settle();
}

describe("every cascader example, picked", () => {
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

	it.each(CASCADER_EXAMPLES.map((example): [string, React.ComponentType] => [example.label, example.component]))(
		"%s picks a leaf from each of its cascaders",
		async (_name: string, Example: React.ComponentType): Promise<void> => {
			const { container } = render(<Example />, { wrapper: UiKitTestProviders });
			await settle();

			for (const trigger of screen.queryAllByRole("combobox")) {
				if (trigger.isConnected && trigger.getAttribute("aria-disabled") !== "true" && !trigger.hasAttribute("disabled")) {
					await pickFirstLeaf(trigger);
				}
			}

			// With something picked, the examples' own clear / reset / remove controls have something to take away.
			for (const button of screen.queryAllByRole("button", { name: CLEARING_BUTTON_NAME })) {
				if (button.isConnected && !button.hasAttribute("disabled")) {
					act((): void => {
						fireEvent.click(button);
					});
				}
			}
			await settle();

			expect(container.childElementCount).toBeGreaterThan(0);
			expect(logged).toEqual([]);
		},
	);
});
