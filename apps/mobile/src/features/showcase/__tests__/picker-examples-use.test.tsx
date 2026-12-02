import { fireEvent, screen } from "@testing-library/react-native";
import * as React from "react";

import { fakeDeviceBoundaries, measureSliders, renderShowcaseExample, settle } from "../../../../test/showcase-example";
import { ColorPicker11Example } from "../examples/color-picker/color-picker-11";
import { ColorPicker13Example } from "../examples/color-picker/color-picker-13";
import { ColorPicker15Example } from "../examples/color-picker/color-picker-15";
import { TimePicker3Example } from "../examples/time-picker/time-picker-3";

beforeEach((): void => {
	fakeDeviceBoundaries();
});

describe("the picker examples, used", () => {
	it("snaps a typed time to five minutes, and says nothing of a time it cannot read", async () => {
		await renderShowcaseExample(<TimePicker3Example />);
		const input = screen.getByPlaceholderText("e.g. 2:30 pm");

		await fireEvent.changeText(input, "2:32 pm");
		await fireEvent(input, "blur");
		expect(screen.getByText("Saved as 14:30.")).toBeOnTheScreen();

		await fireEvent.changeText(input, "teatime");
		await fireEvent(input, "blur");
		expect(screen.getByText("Type a time; it snaps to 5 minutes.")).toBeOnTheScreen();
	});

	it("mixes a colour from its red, green and blue sliders", async () => {
		await renderShowcaseExample(<ColorPicker11Example />);
		await measureSliders();
		expect(screen.getByText("rgb(59, 130, 246)")).toBeOnTheScreen();

		await fireEvent(screen.getByRole("adjustable", { name: "Red" }), "accessibilityAction", { nativeEvent: { actionName: "increment" } });

		expect(screen.getByText("rgb(60, 130, 246)")).toBeOnTheScreen();
	});

	it("refuses a brand colour too light for white text, and takes a dark one", async () => {
		await renderShowcaseExample(<ColorPicker15Example />);
		expect(screen.getByText("Too light for white text: pick a darker colour.")).toBeOnTheScreen();
		expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();

		const input = screen.getByDisplayValue("#fde047");
		await fireEvent.changeText(input, "#1e3a8a");
		await fireEvent(input, "blur");

		expect(screen.queryByText("Too light for white text: pick a darker colour.")).toBeNull();
		expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
	});

	describe("on a fake clock (`settle` advances it)", () => {
		beforeEach((): void => {
			jest.useFakeTimers();
		});

		afterEach((): void => {
			jest.useRealTimers();
		});

		it("says which contrast checks a pale text colour fails", async () => {
			await renderShowcaseExample(<ColorPicker13Example />);
			await fireEvent.press(screen.getByRole("button", { name: /^Text, /u }));
			await settle();

			const input = screen.getByDisplayValue("#64748b");
			await fireEvent.changeText(input, "#eeeeee");
			await fireEvent(input, "blur");

			expect(screen.getByText("Body text fails")).toBeOnTheScreen();
		});
	});
});
