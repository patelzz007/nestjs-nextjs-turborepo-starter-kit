// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AlertShowcase } from "../alert-showcase";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";

/** The showcase's pretend delete takes 1.5 s. */
const DELETE_WAIT_MS = 1_500;

afterEach(() => {
	cleanup();
});

function gallery(): HTMLElement {
	return screen.getByRole("region", { name: "Alert" });
}

describe("AlertShowcase", () => {
	it("renders one alert per status variant, interrupting only for the destructive one", () => {
		render(<AlertShowcase />, { wrapper: UiKitTestProviders });
		expect(within(gallery()).getByRole("alert").textContent).toContain("Refresh failed");
		expect(within(gallery()).getByText("Heads up")).toBeTruthy();
		expect(within(gallery()).getByText("Deploy complete")).toBeTruthy();
		expect(within(gallery()).getByText("Storage at 82%")).toBeTruthy();
	});

	it("dismisses an alert by dropping it from page state and lists what was dismissed", () => {
		render(<AlertShowcase />, { wrapper: UiKitTestProviders });
		const headsUp = within(gallery()).getByText("Heads up").closest('[data-slot="alert"]');
		expect(headsUp).toBeTruthy();
		if (headsUp instanceof HTMLElement) {
			fireEvent.click(within(headsUp).getByRole("button", { name: "Dismiss" }));
		}
		expect(within(gallery()).queryByText("Heads up")).toBeNull();
		expect(within(gallery()).getByText("info")).toBeTruthy();
	});

	it("deletes the users after a short wait, saying so while it works, then closes the dialog", async () => {
		vi.useFakeTimers();
		try {
			render(<AlertShowcase />, { wrapper: UiKitTestProviders });
			act((): void => {
				fireEvent.click(screen.getByRole("button", { name: "Delete users" }));
			});
			const dialog = screen.getByRole("alertdialog");
			expect(within(dialog).getByText("Delete 12 users?")).toBeTruthy();

			act((): void => {
				fireEvent.click(within(dialog).getByRole("button", { name: /Delete users/u }));
			});
			expect(within(dialog).getByText("Deleting…")).toBeTruthy();

			await act(async (): Promise<void> => {
				await vi.advanceTimersByTimeAsync(DELETE_WAIT_MS);
			});
			vi.useRealTimers();
			await waitFor((): void => {
				expect(screen.queryByRole("alertdialog")).toBeNull();
			});
		} finally {
			vi.useRealTimers();
		}
	});
});
