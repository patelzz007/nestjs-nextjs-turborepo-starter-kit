import { fireEvent, render, screen } from "@testing-library/react-native";
import * as Haptics from "expo-haptics";
import * as React from "react";

import type { DateSelectorValue } from "../../lib/date-selector";
import { DateSelector } from "../date-selector";

const BOUNDS = { today: "2026-11-15", minYear: 2024, maxYear: 2027, locale: "en-GB" };

describe("DateSelector periods", () => {
	beforeEach(() => {
		jest.spyOn(Haptics, "selectionAsync").mockResolvedValue(undefined);
	});

	afterEach(() => {
		jest.restoreAllMocks();
	});

	it("picks a half-year, after stepping back a year", async () => {
		const onChange = jest.fn();
		await render(<DateSelector {...BOUNDS} value={{ period: "half-year", operator: "is", year: 2026, halfYear: 0 }} onChange={onChange} />);

		await fireEvent.press(screen.getByRole("button", { name: "Previous year" }));
		expect(screen.getByRole("header", { name: "2025" })).toBeOnTheScreen();
		const [, second] = screen.getAllByRole("button", { name: /2025$/u });
		if (second === undefined) {
			throw new Error("expected two halves of 2025");
		}
		await fireEvent.press(second);

		expect(onChange).toHaveBeenLastCalledWith({ period: "half-year", operator: "is", year: 2025, halfYear: 1 });
	});

	it("marks the years between a range's ends, and picks today's day for a day value", async () => {
		const onChange = jest.fn();
		const years: DateSelectorValue = { period: "year", operator: "between", rangeStart: { year: 2024, value: 0 }, rangeEnd: { year: 2026, value: 0 } };
		const view = await render(<DateSelector {...BOUNDS} value={years} onChange={onChange} />);
		expect(screen.getByRole("button", { name: /2025/u })).toBeOnTheScreen();

		await view.rerender(<DateSelector {...BOUNDS} value={{ period: "day", operator: "is" }} onChange={onChange} />);
		await fireEvent.press(screen.getByRole("button", { name: "Today" }));
		expect(onChange).toHaveBeenLastCalledWith({ period: "day", operator: "is", startDate: "2026-11-15" });
	});

	it("picks a range of days on the calendar for a between filter", async () => {
		const onChange = jest.fn();
		await render(<DateSelector {...BOUNDS} value={{ period: "day", operator: "between" }} onChange={onChange} />);

		await fireEvent.press(screen.getByTestId("day-2026-11-20"));

		expect(onChange).toHaveBeenLastCalledWith({ period: "day", operator: "between", startDate: "2026-11-20", endDate: undefined });
	});

	it("picks today's quarter and half-year", async () => {
		const onChange = jest.fn();
		const view = await render(<DateSelector {...BOUNDS} value={{ period: "quarter", operator: "is" }} onChange={onChange} />);
		await fireEvent.press(screen.getByRole("button", { name: "Today" }));
		expect(onChange).toHaveBeenLastCalledWith({ period: "quarter", operator: "is", year: 2026, quarter: 3 });

		await view.rerender(<DateSelector {...BOUNDS} value={{ period: "half-year", operator: "is" }} onChange={onChange} />);
		await fireEvent.press(screen.getByRole("button", { name: "Today" }));
		expect(onChange).toHaveBeenLastCalledWith({ period: "half-year", operator: "is", year: 2026, halfYear: 1 });
	});

	it("keeps the filter and the period when their chosen option is pressed again, and offers no period choice for one period", async () => {
		const onChange = jest.fn();
		const view = await render(<DateSelector {...BOUNDS} value={{ period: "month", operator: "is" }} onChange={onChange} />);
		await fireEvent.press(screen.getByRole("radio", { name: "Month" }));
		await fireEvent.press(screen.getByRole("radio", { name: "Is" }));
		expect(onChange).not.toHaveBeenCalled();

		await view.rerender(<DateSelector {...BOUNDS} value={{ period: "month", operator: "is" }} onChange={onChange} periodTypes={["month"]} />);
		expect(screen.queryByRole("radio", { name: "Month" })).toBeNull();
	});

	it("reads a typed day and shows its year", async () => {
		const onChange = jest.fn();
		await render(<DateSelector {...BOUNDS} value={{ period: "month", operator: "is" }} onChange={onChange} />);
		const input = screen.getByLabelText("Type a date, Q1 2026 or 2026");

		await fireEvent.changeText(input, "03/02/2025");
		await fireEvent(input, "submitEditing");

		expect(onChange).toHaveBeenLastCalledWith({ period: "day", operator: "is", startDate: "2025-02-03" });
	});
});
