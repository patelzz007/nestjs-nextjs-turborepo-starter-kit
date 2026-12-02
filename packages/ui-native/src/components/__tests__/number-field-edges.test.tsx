import { fireEvent, render, screen } from "@testing-library/react-native";
import * as React from "react";

import { Field } from "../field";
import { NumberField } from "../number-field";

describe("NumberField at its edges", () => {
	it("starts an empty field at its minimum, or at 0 without one", async () => {
		const onChange = jest.fn();
		const view = await render(<NumberField value={null} onChange={onChange} min={5} accessibilityLabel="Guests" />);
		await fireEvent.press(screen.getByRole("button", { name: "Increase" }));
		expect(onChange).toHaveBeenLastCalledWith(5);

		await view.rerender(<NumberField value={null} onChange={onChange} accessibilityLabel="Guests" />);
		await fireEvent.press(screen.getByRole("button", { name: "Decrease" }));
		expect(onChange).toHaveBeenLastCalledWith(0);
	});

	it("starts typing an empty field from nothing, and changes nothing when it loses focus untouched", async () => {
		const onChange = jest.fn();
		const onFocus = jest.fn();
		const onBlur = jest.fn();
		await render(<NumberField value={null} onChange={onChange} onFocus={onFocus} onBlur={onBlur} accessibilityLabel="Guests" testID="field" />);
		const input = screen.getByTestId("field");

		await fireEvent(input, "focus");
		expect(input).toHaveProp("value", "");
		await fireEvent(input, "blur");
		await fireEvent(input, "blur");

		expect(onChange).toHaveBeenCalledTimes(1);
		expect(onChange).toHaveBeenCalledWith(null);
		expect([onFocus.mock.calls.length, onBlur.mock.calls.length]).toEqual([1, 2]);
	});

	it("ignores a screen-reader action it does not know", async () => {
		const onChange = jest.fn();
		await render(<NumberField value={3} onChange={onChange} accessibilityLabel="Guests" testID="field" />);

		await fireEvent(screen.getByTestId("field"), "accessibilityAction", { nativeEvent: { actionName: "activate" } });

		expect(onChange).not.toHaveBeenCalled();
	});

	it("puts both steppers at the end, and takes its name from the field around it", async () => {
		await render(
			<Field label="Quantity">
				<NumberField value={1} onChange={jest.fn()} layout="end" min={1} testID="field" />
			</Field>,
		);

		expect(screen.getByTestId("field")).toHaveProp("accessibilityLabel", "Quantity");
		const [first, second] = screen.getAllByRole("button");
		expect(first).toHaveProp("accessibilityLabel", "Decrease");
		expect(second).toHaveProp("accessibilityLabel", "Increase");
		expect(screen.getByRole("button", { name: "Decrease" })).toBeDisabled();
	});
});
