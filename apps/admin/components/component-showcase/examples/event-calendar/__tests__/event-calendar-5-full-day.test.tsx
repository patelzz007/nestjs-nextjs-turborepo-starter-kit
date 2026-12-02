// @vitest-environment jsdom
// The salon booking calendar's "New appointment" books the first open slot of the business day, and does nothing
// once the day is fully booked.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ResizeObserverStub, testRect } from "@workspace/ui/testing/event-calendar-test-harness";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { EventCalendar5Example } from "../event-calendar-5";

/** More presses than a business day has slots. */
const PRESSES_TO_FILL_THE_DAY = 60;

afterEach((): void => {
	cleanup();
});

/** The business day the column shows, 09:00 to 18:00, drawn at one pixel per minute. */
const BUSINESS_DAY_MINUTES = 540;
const COLUMN_WIDTH_PX = 200;
/** A drag from 10:10 to 10:50: inside the gap between the 09:00 and 11:00 appointments. */
const OPEN_GAP_FROM_PX = 70;
const OPEN_GAP_TO_PX = 110;
/** A drag from 09:10 to 09:40: across the first appointment, which the salon refuses to double-book. */
const BOOKED_FROM_PX = 10;
const BOOKED_TO_PX = 40;
const COLUMN_CENTRE_PX = 100;

/** Lays the day column out at one pixel per minute (jsdom lays nothing out). */
function stubDayColumn(): void {
	vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function stubRect(this: Element): DOMRect {
		const column = this instanceof HTMLElement && this.dataset.slot === "event-calendar-day-column";
		return column ? testRect(0, 0, COLUMN_WIDTH_PX, BUSINESS_DAY_MINUTES) : testRect(0, 0, 0, 0);
	});
}

/** Draws a slot down the day column between two heights. */
function drawSlot(pointerId: number, fromY: number, toY: number): void {
	const column = document.querySelector<HTMLElement>("[data-slot=event-calendar-day-column]");
	if (column === null) {
		throw new Error("the day view has a column");
	}
	act((): void => {
		fireEvent.pointerDown(column, { pointerId, button: 0, clientX: COLUMN_CENTRE_PX, clientY: fromY });
		fireEvent.pointerMove(window, { pointerId, clientX: COLUMN_CENTRE_PX, clientY: toY });
		fireEvent.pointerUp(window, { pointerId, clientX: COLUMN_CENTRE_PX, clientY: toY });
	});
}

describe("EventCalendar5Example drag to book", () => {
	installJsdomUiShims();

	beforeEach((): void => {
		vi.stubGlobal("ResizeObserver", ResizeObserverStub);
	});

	afterEach((): void => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it("books a drawn open span, and refuses one that overlaps an appointment", () => {
		const { container } = render(<EventCalendar5Example />, { wrapper: UiKitTestProviders });
		stubDayColumn();
		const before = container.querySelectorAll("[data-event-id]").length;

		drawSlot(1, BOOKED_FROM_PX, BOOKED_TO_PX);
		expect(container.querySelectorAll("[data-event-id]")).toHaveLength(before);

		drawSlot(2, OPEN_GAP_FROM_PX, OPEN_GAP_TO_PX);
		expect(container.querySelectorAll("[data-event-id]").length).toBeGreaterThan(before);
	});
});

describe("EventCalendar5Example", () => {
	installJsdomUiShims();

	it("books open slots until the day is full, then books nothing more", () => {
		const { container } = render(<EventCalendar5Example />, { wrapper: UiKitTestProviders });
		const book = screen.getByRole("button", { name: "New appointment" });
		const before = container.querySelectorAll("[data-event-id]").length;

		for (let press = 0; press < PRESSES_TO_FILL_THE_DAY; press += 1) {
			act((): void => {
				fireEvent.click(book);
			});
		}
		const full = container.querySelectorAll("[data-event-id]").length;
		expect(full).toBeGreaterThan(before);

		act((): void => {
			fireEvent.click(book);
		});
		expect(container.querySelectorAll("[data-event-id]")).toHaveLength(full);
	});
});
