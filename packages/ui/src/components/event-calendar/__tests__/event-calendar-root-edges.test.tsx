// @vitest-environment jsdom
// The calendar root's quieter paths. A disabled calendar says so to assistive tech. A view the allowed list leaves out
// falls back to the first allowed view, or stays when nothing is listed. Without a time zone the browser's own is used.
// The api clamps a day count below one, finds what overlaps a range (leaving out the excluded event), and lists a day's
// occurrences once each.
import { act, cleanup, render } from "@testing-library/react";
import { parseISO } from "date-fns";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CalendarHarness, ResizeObserverStub, TEST_EVENTS, TEST_NOW } from "@workspace/ui/testing/event-calendar-test-harness";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { EventCalendar, useEventCalendar, type EventCalendarContextValue } from "../event-calendar";

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", ResizeObserverStub);
});

afterEach((): void => {
	cleanup();
	seen.length = 0;
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

const OVERLAP = { start: parseISO("2026-03-16T09:00:00Z"), end: parseISO("2026-03-16T09:20:00Z") };
const OFFSITE_DAY = parseISO("2026-03-19T12:00:00Z");

const seen: EventCalendarContextValue[] = [];

function Probe(): React.JSX.Element {
	seen.push(useEventCalendar());
	return <span />;
}

function current(): EventCalendarContextValue {
	const latest = seen.at(-1);
	if (latest === undefined) {
		throw new Error("calendar never rendered");
	}
	return latest;
}

function root(): HTMLElement | null {
	return document.querySelector<HTMLElement>("[data-slot=event-calendar]");
}

describe("EventCalendar root edges", () => {
	it("says it is disabled", (): void => {
		render(
			<CalendarHarness disabled>
				<Probe />
			</CalendarHarness>,
		);
		expect(root()?.getAttribute("aria-disabled")).toBe("true");
	});

	it("falls back to the first allowed view, and keeps the view when none is listed", (): void => {
		const { unmount } = render(
			<CalendarHarness views={["week", "day"]}>
				<Probe />
			</CalendarHarness>,
		);
		expect(current().state.view).toBe("week");
		unmount();

		render(
			<CalendarHarness views={[]}>
				<Probe />
			</CalendarHarness>,
		);
		expect(current().state.view).toBe("month");
	});

	it("uses the browser's time zone when none is given", (): void => {
		render(
			<UiKitTestProviders>
				<EventCalendar events={TEST_EVENTS} now={TEST_NOW} view="month" date={TEST_NOW}>
					<Probe />
				</EventCalendar>
			</UiKitTestProviders>,
		);
		expect(current().settings.timeZone).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
	});

	it("clamps a day count, finds overlaps without the excluded event, and lists a day's occurrences once", (): void => {
		const onDayCountChange = vi.fn<(count: number) => void>();
		render(
			<CalendarHarness onDayCountChange={onDayCountChange}>
				<Probe />
			</CalendarHarness>,
		);
		act((): void => {
			current().api.setDayCount(0);
		});
		expect(onDayCountChange).toHaveBeenCalledWith(1);

		const ids = (excludeEventId?: string): string[] =>
			current()
				.api.findOverlapping(excludeEventId === undefined ? OVERLAP : { ...OVERLAP, excludeEventId })
				.map(({ eventId }): string => eventId)
				.sort();
		expect(ids()).toEqual(["review", "standup"]);
		expect(ids("standup")).toEqual(["review"]);

		expect(
			current()
				.api.getOccurrencesForDay(OFFSITE_DAY)
				.map(({ eventId }): string => eventId),
		).toEqual(["offsite"]);
	});
});
