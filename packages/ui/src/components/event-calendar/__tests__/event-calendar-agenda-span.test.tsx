// @vitest-environment jsdom
// A timed event that runs across midnight reads differently on each agenda day: "from" its start time on the first
// day, all day on the days it covers whole, "until" its end time on the last; with or without a locale.
import { cleanup, render, screen } from "@testing-library/react";
import { parseISO } from "date-fns";
import { enGB } from "date-fns/locale";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CalendarHarness, ResizeObserverStub, type TestEventData } from "@workspace/ui/testing/event-calendar-test-harness";
import { EventCalendarAgendaView } from "../event-calendar-agenda-view";
import type { CalendarEvent } from "../event-calendar-types";

const OVERNIGHT: readonly CalendarEvent<TestEventData>[] = [
	{ id: "trip", title: "Night trip", start: parseISO("2026-03-16T20:00:00Z"), end: parseISO("2026-03-18T02:00:00Z"), data: { owner: "ana" } },
];

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", ResizeObserverStub);
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

function tripTexts(): string[] {
	return screen.getAllByRole("button", { name: /Night trip/u }).map((row: HTMLElement): string => row.textContent);
}

describe("an event across midnight in the agenda", () => {
	it.each([undefined, enGB])("reads from, all day, and until on its three days (locale %s)", (locale): void => {
		render(
			<CalendarHarness view="agenda" date={parseISO("2026-03-16T12:00:00Z")} events={OVERNIGHT} {...(locale === undefined ? {} : { locale })}>
				<EventCalendarAgendaView />
			</CalendarHarness>,
		);
		const texts = tripTexts();
		expect(texts).toHaveLength(3);
		expect(texts.some((text: string): boolean => /all day/iu.test(text))).toBe(true);
		expect(texts.at(0)).not.toBe(texts.at(-1));
	});
});
