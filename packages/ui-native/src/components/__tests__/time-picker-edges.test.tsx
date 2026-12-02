import { fireEvent, render, screen } from "@testing-library/react-native";
import * as React from "react";

import { displayTime, parseTypedTime, TimePicker, TimePickerPanel } from "../time-picker";

function shortTime(value: string): string {
	return `at ${value}`;
}

describe("the time helpers at their edges", () => {
	it("refuses a typed time past the clock's end, and shows a value it cannot read as written", () => {
		expect(parseTypedTime("25")).toBeNull();
		expect(parseTypedTime("9:75")).toBeNull();
		expect(displayTime("later", 24)).toBe("later");
	});
});

describe("TimePickerPanel at its edges", () => {
	it("picks a second, and the morning on a 12-hour clock", async () => {
		const onChange = jest.fn();
		await render(<TimePickerPanel value="21:15:00" onChange={onChange} hourCycle={12} withSeconds minuteStep={15} />);

		await fireEvent.press(screen.getByRole("button", { name: "30, Seconds" }));
		expect(onChange).toHaveBeenLastCalledWith("21:15:30");
		await fireEvent.press(screen.getByRole("button", { name: "AM, AM or PM" }));
		expect(onChange).toHaveBeenLastCalledWith("09:15:00");
	});

	it("shows only hours when asked", async () => {
		await render(<TimePickerPanel value="09:00" onChange={jest.fn()} hoursOnly withSeconds />);

		expect(screen.queryByLabelText("Minutes")).toBeNull();
		expect(screen.queryByLabelText("Seconds")).toBeNull();
	});
});

describe("TimePicker at its edges", () => {
	it("shows the time in the caller's words, closes from Done without a draft, and throws a draft away on Cancel", async () => {
		const onChange = jest.fn();
		const view = await render(<TimePicker label="Start" value="09:00" onChange={onChange} formatTime={shortTime} />);
		expect(screen.getByText("at 09:00")).toBeOnTheScreen();

		await fireEvent.press(screen.getByRole("combobox", { name: /Start/u }));
		await fireEvent.press(screen.getByRole("button", { name: "Done" }));
		expect(onChange).not.toHaveBeenCalled();

		await view.rerender(<TimePicker label="Start" value="09:00" onChange={onChange} confirm />);
		await fireEvent.press(screen.getByRole("combobox", { name: /Start/u }));
		await fireEvent.press(screen.getByRole("button", { name: "10, Hours" }));
		await fireEvent.press(screen.getByRole("button", { name: "Cancel" }));
		expect(onChange).not.toHaveBeenCalled();
	});
});
