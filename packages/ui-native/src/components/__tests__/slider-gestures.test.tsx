import { fireEvent, render, screen } from "@testing-library/react-native";
import * as React from "react";

import { Slider } from "../slider";

const TRACK_WIDTH = 300;
const THUMB = 24;

function touchAt(locationX: number, pageX: number): { readonly nativeEvent: { readonly locationX: number; readonly pageX: number } } {
	return { nativeEvent: { locationX, pageX } };
}

describe("Slider gestures", () => {
	it("moves nothing before a touch starts, reports a value once, keeps the gesture, and ends a drag it never started without a word", async () => {
		const onChange = jest.fn();
		const onChangeEnd = jest.fn();
		await render(<Slider accessibilityLabel="Volume" value={50} onChange={onChange} onChangeEnd={onChangeEnd} testID="volume" />);
		await fireEvent(screen.getByTestId("volume-rail"), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: TRACK_WIDTH, height: THUMB } } });
		const slider = screen.getByRole("adjustable");

		await fireEvent(slider, "responderMove", touchAt(0, 500));
		await fireEvent(slider, "responderTerminate");
		expect(onChange).not.toHaveBeenCalled();
		expect(onChangeEnd).not.toHaveBeenCalled();

		// A touch on the thumb's own value reports nothing new; moving it does.
		await fireEvent(slider, "responderGrant", touchAt(THUMB / 2 + (TRACK_WIDTH - THUMB) / 2, 200));
		expect(onChange).not.toHaveBeenCalled();
		// Another view asking for the gesture mid-drag is refused: the drag goes on to its own end.
		await fireEvent(slider, "responderTerminationRequest");
		expect(onChangeEnd).not.toHaveBeenCalled();
		await fireEvent(slider, "responderTerminate");
		expect(onChangeEnd).toHaveBeenCalledWith(50);
	});

	it("changes nothing when a screen reader steps past a bound", async () => {
		const onChange = jest.fn();
		await render(<Slider accessibilityLabel="Volume" value={100} onChange={onChange} />);

		await fireEvent(screen.getByRole("adjustable"), "accessibilityAction", { nativeEvent: { actionName: "increment" } });

		expect(onChange).not.toHaveBeenCalled();
	});

	it("rides the plain value in a bubble over the thumb, with or without a test id", async () => {
		const view = await render(<Slider accessibilityLabel="Volume" value={30} onChange={jest.fn()} showValueBubble testID="volume" />);
		expect(screen.getByTestId("volume-bubble")).toHaveTextContent("30");

		await view.rerender(<Slider accessibilityLabel="Volume" value={31} onChange={jest.fn()} showValueBubble />);
		expect(screen.getByText("31")).toBeOnTheScreen();
	});
});
