import { fireEvent, render, screen } from "@testing-library/react-native";
import * as React from "react";

import { RangeSlider } from "../range-slider";

/** The rail laid out wide enough to drag across. */
async function measured(testID: string): Promise<void> {
	await fireEvent(screen.getByTestId(`${testID}-rail`), "layout", { nativeEvent: { layout: { width: 224, height: 24 } } });
}

describe("RangeSlider dragging", () => {
	it("moves the grabbed thumb with the finger, keeps the gesture, and ends nothing it did not start", async () => {
		const onChange = jest.fn();
		const onChangeEnd = jest.fn();
		await render(<RangeSlider value={[25, 75]} onChange={onChange} onChangeEnd={onChangeEnd} thumbLabels={["Minimum", "Maximum"]} testID="range" />);
		await measured("range");
		const area = screen.getByTestId("range");

		await fireEvent(area, "responderMove", { nativeEvent: { locationX: 100, locationY: 12 } });
		await fireEvent(area, "responderTerminate");
		expect(onChange).not.toHaveBeenCalled();
		expect(onChangeEnd).not.toHaveBeenCalled();

		await fireEvent(area, "responderGrant", { nativeEvent: { locationX: 12, locationY: 12 } });
		await fireEvent(area, "responderMove", { nativeEvent: { locationX: 40, locationY: 12 } });
		expect(onChange).toHaveBeenCalledTimes(2);
		// Another view asking for the gesture mid-drag is refused: the drag goes on to its own end.
		await fireEvent(area, "responderTerminationRequest");
		expect(onChangeEnd).not.toHaveBeenCalled();
		await fireEvent(area, "responderTerminate");
		expect(onChangeEnd).toHaveBeenCalledTimes(1);
	});

	it("names a thumb its labels leave out by its place, and states its value for a screen reader without a format", async () => {
		await render(<RangeSlider value={[10, 90]} onChange={jest.fn()} thumbLabels={["Minimum"]} invalid testID="range" />);

		expect(screen.getByLabelText("Minimum")).toHaveProp("accessibilityValue", { min: 0, max: 100, now: 10 });
		expect(screen.getByLabelText("Thumb 2")).toBeOnTheScreen();
	});
});
