import { fireEvent, screen } from "@testing-library/react-native";
import * as React from "react";

import { fakeDeviceBoundaries, renderShowcaseExample, settle } from "../../../../test/showcase-example";
import { EventCalendar2Example } from "../examples/event-calendar/event-calendar-2";
import { EventCalendar3Example } from "../examples/event-calendar/event-calendar-3";
import { EventCalendar5Example } from "../examples/event-calendar/event-calendar-5";

/** Points one hour takes on the kit's time grid. */
const HOUR_HEIGHT = 48;

beforeEach((): void => {
	jest.useFakeTimers();
	fakeDeviceBoundaries();
});

afterEach((): void => {
	jest.useRealTimers();
});

/** A finger on a time grid column, `y` points from its top, `dy` points below where it went down. */
function touch(y: number, dy: number, timestamp: number): object {
	const record = {
		touchActive: true,
		startPageX: 0,
		startPageY: y - dy,
		startTimeStamp: 0,
		currentPageX: 0,
		currentPageY: y,
		currentTimeStamp: timestamp,
		previousPageX: 0,
		previousPageY: y - dy,
		previousTimeStamp: 0,
	};
	return {
		nativeEvent: { locationX: 10, locationY: y, pageX: 0, pageY: y, touches: [{ pageX: 0, pageY: y }], changedTouches: [{ pageX: 0, pageY: y }], timestamp },
		touchHistory: { indexOfSingleActiveTouch: 0, mostRecentTimeStamp: timestamp, numberActiveTouches: 1, touchBank: [record] },
	};
}

/** Drags down the column labelled `column`, from `fromHours` to `toHours` hours below the grid's first hour. */
async function drag(column: string, fromHours: number, toHours: number): Promise<void> {
	const target = screen.getByLabelText(column);
	const from = fromHours * HOUR_HEIGHT;
	const to = toHours * HOUR_HEIGHT;
	await fireEvent(target, "responderGrant", touch(from, 0, 1));
	await fireEvent(target, "responderMove", touch(to, to - from, 2));
	await fireEvent(target, "responderRelease", touch(to, to - from, 3));
	await settle();
}

describe("the event calendar examples' time grids, used", () => {
	it("books a room for a stretch dragged down its free time", async () => {
		await renderShowcaseExample(<EventCalendar2Example />);
		// 12:00 to 13:30 in room 101, free between housekeeping and the Alvarez check-in.
		await drag("101 · King", 4, 5.5);
		expect(screen.getByRole("button", { name: /^New booking/u })).toBeOnTheScreen();
	});

	it("books free time, and refuses a draw over an appointment", async () => {
		await renderShowcaseExample(<EventCalendar5Example />);
		// 9:00 to 10:00 runs into Dana Whitfield's consultation.
		await drag("Wed 17", 0, 1);
		expect(screen.getByText("Drag down a free stretch to book it.")).toBeOnTheScreen();

		// 12:00 to 13:00 is free.
		await drag("Wed 17", 3, 4);
		expect(screen.getByText("Booked.")).toBeOnTheScreen();
		expect(screen.getByRole("button", { name: /^New appointment/u })).toBeOnTheScreen();
	});

	it("opens a blank form at the time tapped on the week's grid", async () => {
		await renderShowcaseExample(<EventCalendar3Example />);
		await fireEvent.press(screen.getByRole("button", { name: "Month" }));
		await settle();
		await fireEvent.press(screen.getByRole("radio", { name: "Week" }));
		await settle();

		const column = screen.getByLabelText("Wed 17");
		await fireEvent(column, "responderGrant", touch(0, 0, 1));
		await fireEvent(column, "responderRelease", touch(0, 0, 2));
		await settle();
		expect(screen.getByText("New event")).toBeOnTheScreen();
	});
});
