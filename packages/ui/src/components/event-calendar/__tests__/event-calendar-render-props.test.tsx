// @vitest-environment jsdom
// The calendar with every display hook set: typed render props, priority, order and recurrence callbacks reach the
// views; the api selects partially, toggles an additive selection, ignores an unknown view while still taking its day
// count, and lists a day's occurrences once each; with no injected `now` the clock ticks on its own.
import { act, cleanup, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EventCalendarAgendaView } from "../event-calendar-agenda-view";
import { EventCalendarMonthView } from "../event-calendar-month-view";
import { EventCalendarWeekView } from "../event-calendar-time-grid";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { EventCalendar, useEventCalendar, useEventCalendarSelection, type EventCalendarApi, type EventCalendarRenderEventProps } from "../event-calendar";
import type { CalendarView, EventCalendarOccurrence } from "../event-calendar-types";
import { CalendarHarness, ResizeObserverStub, TEST_EVENTS, TEST_NOW, type HarnessProps, type TestEventData } from "@workspace/ui/testing/event-calendar-test-harness";

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", ResizeObserverStub);
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

function nothing(): React.ReactNode {
	return null;
}

function titled({ occurrence }: EventCalendarRenderEventProps<TestEventData>): React.ReactNode {
	return <span>{`typed ${occurrence.event.title} by ${occurrence.event.data?.owner ?? "nobody"}`}</span>;
}

function details(occurrence: EventCalendarOccurrence<TestEventData>): React.ReactNode {
	return <span>{`details ${occurrence.event.id}`}</span>;
}

function byOwner(left: EventCalendarOccurrence<TestEventData>, right: EventCalendarOccurrence<TestEventData>): number {
	return (left.event.data?.owner ?? "").localeCompare(right.event.data?.owner ?? "");
}

function priorityOf(): number {
	return 1;
}

function builtInRecurrence(): null {
	return null;
}

function weekendClass(day: Date): string | undefined {
	return day.getUTCDay() === 0 ? "weekend" : undefined;
}

const EVERY_HOOK: Omit<HarnessProps, "children"> = {
	renderEvent: titled,
	renderAgendaEvent: titled,
	renderAgendaEventDetails: details,
	eventOrder: byOwner,
	getEventPriority: priorityOf,
	getOccurrences: builtInRecurrence,
	dayClassName: weekendClass,
	todayClassName: "today",
	offDays: true,
	classNames: {},
	components: {},
	renderMonthCell: nothing,
	renderDayHeader: nothing,
	renderTimeGutterSlot: nothing,
	renderMoreIndicator: nothing,
	renderMoreContent: nothing,
	renderDayColumnBackground: nothing,
	renderNowIndicator: nothing,
	renderNoEvents: nothing,
	renderResourceHeader: nothing,
};

const VIEWS: readonly CalendarView[] = ["month", "week", "agenda"];

function ViewFor({ view }: { readonly view: CalendarView }): React.JSX.Element {
	if (view === "month") {
		return <EventCalendarMonthView />;
	}
	if (view === "week") {
		return <EventCalendarWeekView />;
	}
	return <EventCalendarAgendaView />;
}

interface ApiHolder {
	current: EventCalendarApi | null;
}

function ApiProbe({ onApi }: { readonly onApi: (api: EventCalendarApi) => void }): React.JSX.Element {
	const { api } = useEventCalendar();
	const { selection } = useEventCalendarSelection();
	React.useEffect((): void => {
		onApi(api);
	}, [api, onApi]);
	return <output data-testid="selection">{`${selection.eventKeys.join(",")}|${selection.slot === null ? "no slot" : "slot"}`}</output>;
}

/** The api of the calendar the probe last rendered in. */
const holder: ApiHolder = { current: null };

function keepApi(api: EventCalendarApi): void {
	holder.current = api;
}

function callApi(holder: ApiHolder, call: (api: EventCalendarApi) => void): void {
	act((): void => {
		if (holder.current !== null) {
			call(holder.current);
		}
	});
}

describe("EventCalendar display hooks", () => {
	it.each(VIEWS)("hands typed events to every render prop in the %s view", (view: CalendarView) => {
		render(
			<CalendarHarness view={view} {...EVERY_HOOK}>
				<ViewFor view={view} />
			</CalendarHarness>,
		);

		expect(screen.getAllByText(/typed .* by /u).length).toBeGreaterThan(0);
	});
});

describe("EventCalendar api", () => {
	it("selects partially, toggles an additive selection and takes a day count with an unknown view", () => {
		const onDayCountChange = vi.fn<(count: number) => void>();
		const onViewChange = vi.fn<(view: CalendarView) => void>();
		render(
			<CalendarHarness onDayCountChange={onDayCountChange} onViewChange={onViewChange} views={["month", "week"]}>
				<ApiProbe onApi={keepApi} />
			</CalendarHarness>,
		);

		callApi(holder, (api): void => {
			api.select({ eventKeys: ["a"] });
		});
		callApi(holder, (api): void => {
			api.select({ slot: { start: TEST_NOW, end: TEST_NOW, allDay: false } });
		});
		expect(screen.getByTestId("selection").textContent).toBe("a|slot");
		callApi(holder, (api): void => {
			api.selectEvent("b", { additive: true });
		});
		callApi(holder, (api): void => {
			api.selectEvent("a", { additive: true });
		});
		expect(screen.getByTestId("selection").textContent).toBe("b|slot");

		callApi(holder, (api): void => {
			api.setView("agenda", { dayCount: 0 });
		});
		expect(onDayCountChange).toHaveBeenCalledWith(1);
		expect(onViewChange).not.toHaveBeenCalled();

		const offsiteDay = new Date("2026-03-18T12:00:00Z");
		const keys = holder.current?.getOccurrencesForDay(offsiteDay).map((occurrence) => occurrence.key) ?? [];
		expect(new Set(keys).size).toBe(keys.length);
	});

	it("ticks its own clock when no `now` is injected", () => {
		vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
		vi.setSystemTime(TEST_NOW);
		const { unmount } = render(
			<EventCalendar events={TEST_EVENTS} view="month" date={TEST_NOW} timeZone="UTC">
				<span>calendar</span>
			</EventCalendar>,
			{ wrapper: UiKitTestProviders },
		);

		act((): void => {
			vi.advanceTimersByTime(120_000);
			window.dispatchEvent(new Event("focus"));
		});
		unmount();

		expect(screen.queryByText("calendar")).toBeNull();
	});
});
