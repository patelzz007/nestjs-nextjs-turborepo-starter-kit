import { fireEvent, screen } from "@testing-library/react-native";
import * as React from "react";

import { fakeDeviceBoundaries, measureSliders, renderShowcaseExample } from "../../../../test/showcase-example";
import { CodeBlock13Example } from "../examples/code-block/code-block-13";
import { Field7Example } from "../examples/field/field-7";
import { Input22Example } from "../examples/input/input-22";
import { MessageScroller3Example } from "../examples/message-scroller/message-scroller-3";
import { QrCode1Example } from "../examples/qr-code/qr-code-1";
import { Slider10Example } from "../examples/slider/slider-10";
import { Textarea6Example } from "../examples/textarea/textarea-6";
import { Trace17Example } from "../examples/trace/trace-17";

beforeEach((): void => {
	jest.useFakeTimers();
	fakeDeviceBoundaries();
});

afterEach((): void => {
	jest.useRealTimers();
});

describe("form examples, used", () => {
	it("calls a short password too short, and a long one good", async () => {
		await renderShowcaseExample(<Input22Example />);
		const password = screen.getByLabelText("Password");

		await fireEvent.changeText(password, "abc");
		expect(screen.getByText("Too short: use 8 or more characters.")).toBeOnTheScreen();
		await fireEvent.changeText(password, "long enough now");
		expect(screen.getByText("Good: long enough.")).toBeOnTheScreen();
	});

	it("accepts a profile address of lower-case letters, digits and dashes", async () => {
		await renderShowcaseExample(<Field7Example />);
		expect(screen.getByRole("button", { name: "Save profile" })).toBeDisabled();

		await fireEvent.changeText(screen.getByDisplayValue("avery chen"), "avery-chen");

		expect(screen.queryByText("Use lower-case letters, digits and dashes only.")).toBeNull();
		expect(screen.getByRole("button", { name: "Save profile" })).toBeEnabled();
	});

	it("names one month in the singular", async () => {
		await renderShowcaseExample(<Slider10Example />);
		await measureSliders();
		const slider = screen.getByRole("adjustable", { name: "Duration" });

		for (let step = 0; step < 5; step += 1) {
			await fireEvent(slider, "accessibilityAction", { nativeEvent: { actionName: "decrement" } });
		}

		expect(slider).toHaveAccessibilityValue({ text: "1 month" });
	});

	it("warns as a bio nears its limit", async () => {
		await renderShowcaseExample(<Textarea6Example />);

		await fireEvent.changeText(screen.getByLabelText("Bio"), "x".repeat(270));

		expect(screen.getByText("10")).toBeOnTheScreen();
	});

	it("keeps drawing the sample code while the encoded value is empty", async () => {
		await renderShowcaseExample(<QrCode1Example />);

		await fireEvent.changeText(screen.getByLabelText("Encoded value"), "");

		expect(screen.getByLabelText("QR code of the encoded value")).toBeOnTheScreen();
	});

	it("sends nothing for a blank question submitted from the keyboard", async () => {
		await renderShowcaseExample(<MessageScroller3Example />);
		const bubbles = screen.queryAllByText(/./u).length;

		await fireEvent(screen.getByLabelText("Question"), "submitEditing");

		expect(screen.queryAllByText(/./u)).toHaveLength(bubbles);
	});

	it("marks a dismissed finding as dismissed", async () => {
		await renderShowcaseExample(<Trace17Example />);

		await fireEvent.press(screen.getByText("Password in the error log"));
		await fireEvent.press(screen.getByRole("button", { name: "Dismiss" }));

		expect(screen.getByText("Dismissed: Password in the error log")).toBeOnTheScreen();
	});

	it("counts no matches for an empty search", async () => {
		await renderShowcaseExample(<CodeBlock13Example />);
		const zeros = screen.queryAllByText("0").length;

		await fireEvent.changeText(screen.getByLabelText("Search the file"), "");

		expect(screen.queryAllByText("0")).toHaveLength(zeros + 1);
	});
});
