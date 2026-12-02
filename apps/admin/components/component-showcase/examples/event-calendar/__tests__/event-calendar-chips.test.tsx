// @vitest-environment jsdom
// The examples' custom event chips and draft seeding take any event of their calendar, and an event's payload, colour
// and minutes are all optional: a chip with no payload draws nothing of its own, an all-day block (no minutes) gets no
// service line, and an uncoloured event opens its edit draft in the default tone.
import { cleanup, render } from "@testing-library/react";
import type { EventCalendarRenderEventProps } from "@workspace/ui/components/event-calendar/event-calendar";
import type { CalendarEvent, EventCalendarEventData } from "@workspace/ui/components/event-calendar/event-calendar-types";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import type * as React from "react";
import { afterEach, describe, expect, it } from "vitest";

import { editDraft } from "@/components/component-showcase/examples/event-calendar/event-calendar-3";
import { renderChip as renderProjectChip } from "@/components/component-showcase/examples/event-calendar/event-calendar-4";
import { renderChip as renderAppointmentChip } from "@/components/component-showcase/examples/event-calendar/event-calendar-5";

const START = new Date("2026-06-17T10:00:00");
const END = new Date("2026-06-17T11:30:00");

/** The render props a chip receives for one occurrence of `event`, all-day (no minutes) unless `minutes` are given. */
function chipProps<TData extends EventCalendarEventData>(
	event: CalendarEvent<TData>,
	minutes?: { readonly startMin: number; readonly endMin: number },
): EventCalendarRenderEventProps<TData> {
	const occurrence = { key: `${event.id}::${String(START.getTime())}`, eventId: event.id, event, start: START, end: END, allDay: minutes === undefined, isRecurring: false };
	return {
		occurrence,
		segment: { occurrence, day: START, isStart: true, isEnd: true, continuesBefore: false, continuesAfter: false, ...minutes },
		view: "day",
		isDragging: false,
		isSelected: false,
	};
}

function renderNode(node: React.ReactNode): HTMLElement {
	const { container } = render(<div>{node}</div>, { wrapper: UiKitTestProviders });
	return container;
}

afterEach((): void => {
	cleanup();
});

describe("event calendar chips for events without the optional parts", (): void => {
	it("draws no project chip for an event with no category", (): void => {
		expect(renderProjectChip(chipProps({ id: "p", title: "Loose", start: START, end: END }))).toBeNull();
	});

	it("draws no appointment chip for an event with no client", (): void => {
		expect(renderAppointmentChip(chipProps({ id: "a", title: "Hold", start: START, end: END }))).toBeNull();
	});

	it("leaves the service line off an all-day appointment block", (): void => {
		const node = renderAppointmentChip(
			chipProps({ id: "a", title: "Dana", start: START, end: END, data: { client: "Dana Whitfield", initials: "DW", service: "consultation" } }),
		);
		const container = renderNode(node);

		expect(container.textContent).toContain("Dana Whitfield");
		expect(container.textContent).not.toContain("Consultation");
	});

	it("opens an uncoloured, untimed-flag event in the default tone and as a timed event", (): void => {
		const draft = editDraft({ id: "e", title: "Plain", start: START, end: END });

		expect(draft.allDay).toBe(false);
		expect(draft.color).toBeDefined();
		expect(draft.title).toBe("Plain");
	});
});
