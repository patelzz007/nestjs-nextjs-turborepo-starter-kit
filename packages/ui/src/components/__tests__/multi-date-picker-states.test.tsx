// @vitest-environment jsdom
// The multi-date picker's own states. Uncontrolled, its trigger opens the calendar. A controlled value only reports a
// pick and waits for the parent. A day it cannot read is left out. While loading, the trigger is marked and disabled.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { stubResizeObserverForCalendarDropdowns } from "@workspace/ui/testing/calendar-dropdowns";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MultiDatePicker } from "../multi-date-picker";

type OnValueChange = (value: readonly string[]) => void;

beforeEach((): void => {
	stubResizeObserverForCalendarDropdowns();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

function formatIso(date: Date): string {
	return `${String(date.getFullYear())}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

describe("MultiDatePicker states", () => {
	it("opens on its own trigger when uncontrolled", (): void => {
		render(<MultiDatePicker placeholder="Pick days" />, { wrapper: UiKitTestProviders });
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Pick days" }));
		});
		expect(document.querySelector("button[data-day]")).not.toBeNull();
	});

	it("only reports a pick on a controlled value, and leaves out a day it cannot read", (): void => {
		const onValueChange = vi.fn<OnValueChange>();
		render(<MultiDatePicker defaultOpen value={["2026-10-03", "not-a-day"]} onValueChange={onValueChange} formatDate={formatIso} />, { wrapper: UiKitTestProviders });

		const trigger = screen.getByRole("button", { name: /2026-10-03/u });
		expect(trigger.textContent).not.toContain("not-a-day");
		const day = document.querySelector<HTMLButtonElement>('button[data-day="2026-10-14"]');
		if (day === null) {
			throw new Error("no day to pick");
		}
		act((): void => {
			fireEvent.click(day);
		});
		expect(onValueChange).toHaveBeenLastCalledWith(["2026-10-03", "2026-10-14"]);
		expect(trigger.textContent).not.toContain("2026-10-14");
	});

	it("marks and disables the trigger while loading", (): void => {
		render(<MultiDatePicker placeholder="Pick days" loading />, { wrapper: UiKitTestProviders });
		const trigger = screen.getByRole("button", { name: "Pick days" });
		expect(trigger.hasAttribute("data-loading")).toBe(true);
		expect(trigger.hasAttribute("disabled")).toBe(true);
	});
});
