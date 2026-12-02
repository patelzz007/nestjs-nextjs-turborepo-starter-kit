// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { calendarDropdownOptionTexts, stubResizeObserverForCalendarDropdowns } from "@workspace/ui/testing/calendar-dropdowns";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DatePicker } from "../date-picker";
import { accessibilityViolations } from "../../testing/axe";

beforeEach((): void => {
	stubResizeObserverForCalendarDropdowns();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

/** Module-scope formatter so the prop identity is stable across renders. */
function formatIso(date: Date): string {
	return date.toISOString().slice(0, "yyyy-MM-dd".length);
}

/** The calendar's button for one `yyyy-MM-dd` day. */
function dayButton(day: string): HTMLElement {
	const button = document.querySelector<HTMLElement>(`[data-day="${day}"] button`);
	if (button === null) {
		throw new Error(`No calendar day ${day}`);
	}
	return button;
}

describe("DatePicker", () => {
	it("has no serious accessibility problems, closed and with its calendar open (enhancement 3.2)", async (): Promise<void> => {
		const labelled = (open: boolean): React.JSX.Element => (
			<>
				<label htmlFor="a11y-start">Start date</label>
				<DatePicker id="a11y-start" open={open} placeholder="Pick" />
			</>
		);
		const { unmount } = render(labelled(false), { wrapper: UiKitTestProviders });
		await expect(accessibilityViolations(document.body)).resolves.toStrictEqual([]);
		unmount();
		render(labelled(true), { wrapper: UiKitTestProviders });
		await expect(accessibilityViolations(document.body)).resolves.toStrictEqual([]);
		expect(screen.getByRole("dialog", { name: "Choose a date" })).toBeTruthy();
	});

	it("names its trigger with ariaLabel when no visible label points at it", async (): Promise<void> => {
		render(<DatePicker ariaLabel="Signed up on or after" placeholder="Pick a date" />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("button", { name: "Signed up on or after" })).toBeTruthy();
		await expect(accessibilityViolations(document.body)).resolves.toStrictEqual([]);
	});

	it("forwards its ref to the trigger button", (): void => {
		const ref = React.createRef<HTMLButtonElement>();
		render(<DatePicker ref={ref} id="start" placeholder="Select a date" />, { wrapper: UiKitTestProviders });
		expect(ref.current).toBeInstanceOf(HTMLButtonElement);
		expect(ref.current?.id).toBe("start");
	});

	it("shows the caller's placeholder while empty — it has no copy of its own", (): void => {
		render(<DatePicker placeholder="Select start date" />, { wrapper: UiKitTestProviders });
		expect(screen.getByText("Select start date")).toBeTruthy();
	});

	it("renders an uncontrolled defaultValue through formatDate and mirrors it in the hidden input", (): void => {
		const { container } = render(<DatePicker name="start" defaultValue="2026-04-29" formatDate={formatIso} />, { wrapper: UiKitTestProviders });
		expect(screen.getByRole("button").textContent).toContain(formatIso(new Date(2026, 3, 29)));
		expect(container.querySelector<HTMLInputElement>('input[name="start"]')?.value).toBe("2026-04-29");
	});

	it("reports open changes and stays closed while the parent keeps open={false}", (): void => {
		const onOpenChange = vi.fn();
		render(<DatePicker open={false} onOpenChange={onOpenChange} placeholder="Pick" />, { wrapper: UiKitTestProviders });
		fireEvent.click(screen.getByRole("button", { name: "Pick" }));
		expect(onOpenChange).toHaveBeenCalledWith(true);
		expect(document.querySelector('[data-slot="calendar"]')).toBeNull();
	});

	it("renders the calendar when the parent sets open", (): void => {
		render(<DatePicker open placeholder="Pick" />, { wrapper: UiKitTestProviders });
		expect(document.querySelector('[data-slot="calendar"]')).not.toBeNull();
	});

	it("passes onBlur and onFocus through to the trigger", (): void => {
		const onBlur = vi.fn();
		const onFocus = vi.fn();
		render(<DatePicker placeholder="Pick" onBlur={onBlur} onFocus={onFocus} />, { wrapper: UiKitTestProviders });
		const trigger = screen.getByRole("button", { name: "Pick" });
		fireEvent.focus(trigger);
		fireEvent.blur(trigger);
		expect(onFocus).toHaveBeenCalledTimes(1);
		expect(onBlur).toHaveBeenCalledTimes(1);
	});

	it("keeps a picked day itself while uncontrolled, closes, and writes it the default way", (): void => {
		const onValueChange = vi.fn<(value: string) => void>();
		const { container } = render(<DatePicker name="start" defaultValue="2026-04-29" defaultOpen onValueChange={onValueChange} placeholder="Pick" />, {
			wrapper: UiKitTestProviders,
		});
		fireEvent.click(dayButton("2026-04-15"));
		expect(onValueChange).toHaveBeenCalledWith("2026-04-15");
		expect(container.querySelector<HTMLInputElement>('input[name="start"]')?.value).toBe("2026-04-15");
		expect(screen.getByRole("button", { name: /April 15th, 2026/u })).toBeTruthy();
	});

	it("only reports a pick while controlled, ignores un-picking the chosen day, and submits an empty value while empty", (): void => {
		const onValueChange = vi.fn<(value: string) => void>();
		const { container, rerender } = render(<DatePicker name="start" value="2026-04-29" open onValueChange={onValueChange} placeholder="Pick" />, {
			wrapper: UiKitTestProviders,
		});
		fireEvent.click(dayButton("2026-04-29"));
		expect(onValueChange).not.toHaveBeenCalled();
		fireEvent.click(dayButton("2026-04-15"));
		expect(onValueChange).toHaveBeenCalledWith("2026-04-15");
		expect(container.querySelector<HTMLInputElement>('input[name="start"]')?.value).toBe("2026-04-29");

		rerender(<DatePicker name="start" placeholder="Pick" loading />);
		expect(container.querySelector<HTMLInputElement>('input[name="start"]')?.value).toBe("");
		expect(screen.getByRole("button", { name: "Pick" }).hasAttribute("data-loading")).toBe(true);
	});

	it("limits the calendar's year dropdown to fromDate…toDate", (): void => {
		render(<DatePicker open placeholder="Pick" fromDate="1990-06-15" toDate="1993-02-01" />, { wrapper: UiKitTestProviders });
		const years = calendarDropdownOptionTexts("Choose the Year");
		expect(years).toStrictEqual(["1990", "1991", "1992", "1993"]);
	});
});
