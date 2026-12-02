import { fireEvent, screen } from "@testing-library/react-native";
import * as React from "react";

import { fakeDeviceBoundaries, renderShowcaseExample, settle } from "../../../../test/showcase-example";
import { CodeBlock22Example } from "../examples/code-block/code-block-22";
import { ContextMenu7Example } from "../examples/context-menu/context-menu-7";
import { EmojiPicker2Example } from "../examples/emoji-picker/emoji-picker-2";
import { EmojiPicker4Example } from "../examples/emoji-picker/emoji-picker-4";
import { EmojiPicker6Example } from "../examples/emoji-picker/emoji-picker-6";
import { FileType9Example } from "../examples/file-type/file-type-9";
import { Trace19Example } from "../examples/trace/trace-19";

beforeEach((): void => {
	jest.useFakeTimers();
	fakeDeviceBoundaries();
});

afterEach((): void => {
	jest.useRealTimers();
});

describe("more examples, used", () => {
	it("applies an agent's fix once it is accepted", async () => {
		await renderShowcaseExample(<CodeBlock22Example />);
		await fireEvent.press(screen.getByRole("button", { name: "Accept" }));
		expect(screen.getByText("Fix applied")).toBeOnTheScreen();
	});

	it("picks a person from a long-pressed area's menu", async () => {
		await renderShowcaseExample(<ContextMenu7Example />);
		await fireEvent(screen.getByText("Long press here"), "longPress");
		await settle();
		await fireEvent.press(screen.getByRole("radio", { name: "Ben Ortiz" }));
		await settle();

		await fireEvent(screen.getByText("Long press here"), "longPress");
		await settle();
		expect(screen.getByRole("radio", { name: "Ben Ortiz" })).toBeChecked();
	});

	it("sends nothing for a blank message submitted from the keyboard", async () => {
		await renderShowcaseExample(<EmojiPicker2Example />);
		const bubbles = screen.queryAllByText(/./u).length;

		await fireEvent(screen.getByLabelText("Message"), "submitEditing");

		expect(screen.queryAllByText(/./u)).toHaveLength(bubbles);
	});

	it("takes a page's icon off, then offers to add one and opens the picker without a Remove", async () => {
		await renderShowcaseExample(<EmojiPicker4Example />);
		await fireEvent.press(screen.getByRole("button", { name: "Remove" }));
		expect(screen.getByText("Workspace /  Product roadmap")).toBeOnTheScreen();

		await fireEvent.press(screen.getByRole("button", { name: "Add icon" }));
		expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
	});

	it("denies a member without 2FA a page that needs it", async () => {
		await renderShowcaseExample(<Trace19Example />);
		await fireEvent.press(screen.getByRole("combobox", { name: /^Member/u }));
		await fireEvent.press(screen.getByRole("radio", { name: "Sam Okafor" }));
		await fireEvent.press(screen.getByRole("combobox", { name: /^Page/u }));
		await fireEvent.press(screen.getByRole("radio", { name: "API keys" }));
		await settle();

		expect(screen.getByText("Sam cannot open API keys")).toBeOnTheScreen();
		expect(screen.getByText("Denied: needs 2FA, and Sam has it off")).toBeOnTheScreen();
	});

	it("suggests emoji for an open shortcode and completes it with the one picked", async () => {
		await renderShowcaseExample(<EmojiPicker6Example />);
		await fireEvent.changeText(screen.getByLabelText("Message"), "Party :tad");
		await fireEvent.press(screen.getByRole("button", { name: "party popper" }));

		expect(screen.getByDisplayValue("Party 🎉")).toBeOnTheScreen();
		expect(screen.queryByRole("list")).toBeNull();
	});

	it("explains what a blank name and an unknown extension resolve to", async () => {
		await renderShowcaseExample(<FileType9Example />);
		const input = screen.getByDisplayValue("Q3 report.pdf");

		await fireEvent.changeText(input, "   ");
		expect(screen.getByText("Nothing to resolve yet, so it shows a blank page.")).toBeOnTheScreen();

		await fireEvent.changeText(input, "notes.xyz");
		expect(screen.getByText("Unknown extension, so it shows a neutral page with its label.")).toBeOnTheScreen();
	});
});
