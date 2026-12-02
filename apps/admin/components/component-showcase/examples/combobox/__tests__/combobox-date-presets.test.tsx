// @vitest-environment jsdom
// The due-date combobox example (c-combobox-25): on a Sunday that is also the last day of a month, "End of week" and
// "End of month" look a period ahead rather than offering today; "Custom date..." opens a calendar seeded with
// tomorrow (or the date already set), Confirm sets it, and "No date" clears it.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { Combobox25Example } from "../combobox-25";

/** Sunday 31 May 2026: the end of a week and of a month. */
const SUNDAY_MONTH_END = new Date(2026, 4, 31, 12, 0, 0);

beforeEach((): void => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(SUNDAY_MONTH_END);
});

afterEach((): void => {
	cleanup();
	vi.useRealTimers();
});

function trigger(): HTMLElement {
	return screen.getByRole("combobox", { name: "Open options" });
}

function openList(): void {
	act((): void => {
		fireEvent.click(trigger());
	});
}

function pick(name: RegExp): void {
	act((): void => {
		fireEvent.click(screen.getByRole("option", { name }));
	});
}

describe("the due-date combobox", () => {
	installJsdomUiShims();

	it("looks a week and a month ahead when today already ends them", () => {
		render(<Combobox25Example />, { wrapper: UiKitTestProviders });
		openList();

		expect(screen.getByRole("option", { name: /^End of week/u }).textContent).toContain("07/06/2026");
		expect(screen.getByRole("option", { name: /^End of month/u }).textContent).toContain("30/06/2026");
	});

	it("sets a custom date from the calendar, reseeds it from that date, and clears it", async () => {
		render(<Combobox25Example />, { wrapper: UiKitTestProviders });
		openList();
		pick(/^Custom date/u);
		await screen.findByRole("dialog", { name: "Pick a date" });
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
		});
		expect(trigger().textContent).toContain("Jun 1");

		openList();
		pick(/^Custom date/u);
		await screen.findByRole("dialog", { name: "Pick a date" });
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
		});
		expect(trigger().textContent).toContain("Jun 1");

		openList();
		pick(/^No date/u);
		expect(trigger().textContent).toContain("Set start");
	});
});
