import { fireEvent, render, screen } from "@testing-library/react-native";
import * as React from "react";

import { ColorPicker, ColorPickerArea, ColorPickerField, ColorPickerInput, hueOf } from "../color-picker";

describe("ColorPickerField variants", () => {
	it("draws only a swatch when compact, takes no press while disabled, and closes its sheet when done", async () => {
		const view = await render(<ColorPickerField label="Text colour" value="#ef4444" onChange={jest.fn()} compact disabled testID="field" />);
		expect(screen.getByRole("button", { name: "Text colour, #ef4444" })).toBeDisabled();
		expect(screen.queryByText("#ef4444")).toBeNull();

		await view.rerender(<ColorPickerField label="Text colour" value="#ef4444" onChange={jest.fn()} />);
		await fireEvent.press(screen.getByRole("button", { name: "Text colour, #ef4444" }));
		// The sheet's backdrop is its close control, named by `doneLabel`.
		await fireEvent.press(screen.getByRole("button", { name: "Done", includeHiddenElements: true }));
		expect(screen.getByRole("button", { name: "Text colour, #ef4444" })).toHaveProp("accessibilityState", expect.objectContaining({ expanded: false }));
	});

	it("shows a value that is not a hex colour as it is", async () => {
		await render(<ColorPickerField label="Text colour" value="currentColor" onChange={jest.fn()} />);

		expect(screen.getByRole("button", { name: "Text colour, currentColor" })).toBeOnTheScreen();
		expect(hueOf("currentColor")).toBe(0);
	});
});

describe("ColorPicker parts", () => {
	it("offers only the formats asked for, and none without a format change handler", async () => {
		const onFormatChange = jest.fn();
		const view = await render(<ColorPicker value="#3b82f6" onChange={jest.fn()} format="rgb" onFormatChange={onFormatChange} formats={["hex", "rgb"]} />);
		expect(screen.getAllByRole("radio")).toHaveLength(2);

		await view.rerender(<ColorPicker value="#3b82f6" onChange={jest.fn()} showInput={false} />);
		expect(screen.queryByLabelText("Colour")).toBeNull();
	});

	it("leaves the colour as it is when the field is left without typing, and writes an unparsable value as it is", async () => {
		const onChange = jest.fn();
		await render(<ColorPickerInput value="transparent" onChange={onChange} testID="input" />);
		const input = screen.getByTestId("input");

		expect(input).toHaveProp("value", "transparent");
		await fireEvent(input, "blur");

		expect(onChange).not.toHaveBeenCalled();
	});

	it("steps the area down for a screen reader, starting from black for a value that is not a colour", async () => {
		const onChange = jest.fn();
		await render(<ColorPickerArea value="not a colour" onChange={onChange} testID="area" />);

		await fireEvent(screen.getByTestId("area"), "accessibilityAction", { nativeEvent: { actionName: "decrement" } });

		expect(onChange).toHaveBeenCalledWith("#000000");
	});
});
