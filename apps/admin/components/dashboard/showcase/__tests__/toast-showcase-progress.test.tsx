// @vitest-environment jsdom
// The toast showcase's progress toast and action toast. The progress toast ticks to 100% and turns into a success,
// also under React's Strict Mode. Starting it again replaces the running ticks, and leaving the page stops them. The
// action toast's Review button opens the review.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { ToastShowcase } from "../toast-showcase";

/** The progress toast ticks every 250 ms in steps of 10%: ten ticks reach 100%. */
const TICK_MS = 250;
const TICKS_TO_DONE = 10;

beforeEach((): void => {
	vi.useFakeTimers();
});

afterEach((): void => {
	cleanup();
	vi.useRealTimers();
	vi.restoreAllMocks();
});

function StrictShowcase(): React.JSX.Element {
	return (
		<React.StrictMode>
			<ToastShowcase />
		</React.StrictMode>
	);
}

function tick(times: number): void {
	act((): void => {
		vi.advanceTimersByTime(TICK_MS * times);
	});
}

describe("the toast showcase's progress toast", () => {
	installJsdomUiShims();

	it("ticks to 100% and turns into a success under Strict Mode", () => {
		render(<StrictShowcase />, { wrapper: UiKitTestProviders });
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Progress bar" }));
		});
		tick(1);
		expect(screen.getByText("Verifying 1,248 rows… 10%")).toBeTruthy();

		tick(TICKS_TO_DONE);
		expect(screen.getByText("Deployment verified")).toBeTruthy();
	});

	it("replaces running ticks when started again, and stops them when the page goes", () => {
		const clearInterval = vi.spyOn(window, "clearInterval");
		const { unmount } = render(<ToastShowcase />, { wrapper: UiKitTestProviders });
		const start = screen.getByRole("button", { name: "Progress bar" });
		act((): void => {
			fireEvent.click(start);
		});
		act((): void => {
			fireEvent.click(start);
		});
		expect(clearInterval).toHaveBeenCalledTimes(1);

		unmount();
		expect(clearInterval).toHaveBeenCalledTimes(2);
	});

	it("opens the review from the action toast", () => {
		render(<ToastShowcase />, { wrapper: UiKitTestProviders });
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "With action" }));
		});
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Review" }));
		});
		expect(screen.getByText("Review opened")).toBeTruthy();
	});
});
