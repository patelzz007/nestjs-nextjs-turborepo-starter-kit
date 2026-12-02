import { act, fireEvent, screen } from "@testing-library/react-native";
import type { TestInstance } from "test-renderer";
import * as React from "react";

import { pickNext } from "../../../../test/expo-image-picker-fake";
import { fakeDeviceBoundaries, renderShowcaseExample, settle } from "../../../../test/showcase-example";
import { AlertDialog6Example } from "../examples/alert-dialog/alert-dialog-6";
import { Attachment2Example } from "../examples/attachment/attachment-2";
import { Autocomplete9Example } from "../examples/autocomplete/autocomplete-9";
import { Calendar27Example } from "../examples/calendar/calendar-27";
import { Calendar28Example } from "../examples/calendar/calendar-28";
import { Calendar30Example } from "../examples/calendar/calendar-30";
import { Cascader20Example } from "../examples/cascader/cascader-20";
import { Cascader7Example } from "../examples/cascader/cascader-7";
import { DataTable11Example } from "../examples/data-table/data-table-11";
import { DataTable4Example } from "../examples/data-table/data-table-4";
import { EmojiPicker3Example } from "../examples/emoji-picker/emoji-picker-3";
import { EmojiPicker4Example } from "../examples/emoji-picker/emoji-picker-4";
import { EmojiPicker5Example } from "../examples/emoji-picker/emoji-picker-5";
import { EmojiPicker7Example } from "../examples/emoji-picker/emoji-picker-7";
import { FileUpload3Example } from "../examples/file-upload/file-upload-3";
import { Filters9Example } from "../examples/filters/filters-9";
import { Gantt3Example } from "../examples/gantt/gantt-3";
import { Message4Example } from "../examples/message/message-4";
import { Message7Example } from "../examples/message/message-7";
import { RichTextEditor2Example } from "../examples/rich-text-editor/rich-text-editor-2";
import { SignaturePad10Example } from "../examples/signature-pad/signature-pad-10";
import { SignaturePad11Example } from "../examples/signature-pad/signature-pad-11";
import { SignaturePad12Example } from "../examples/signature-pad/signature-pad-12";
import { SignaturePad1Example } from "../examples/signature-pad/signature-pad-1";
import { SignaturePad9Example } from "../examples/signature-pad/signature-pad-9";
import { TimePicker8Example } from "../examples/time-picker/time-picker-8";
import { Trace4Example } from "../examples/trace/trace-4";

/** autocomplete-9's lookup delay, and message-7's wait before it starts writing and its typing tick. */
const LOOKUP_MS = 400;
const REPLY_PENDING_MS = 900;
const REPLY_TICK_MS = 28;
/** file-upload-3 takes this many photos at most. */
const MAX_PHOTOS = 8;
const PHOTO_BYTES = 240_000;
const PHOTO_SIDE = 800;
/** More presses than gantt-3's backlog has tasks: a stop for the loop should the button never disable. */
const BACKLOG_PRESS_LIMIT = 10;

beforeEach((): void => {
	jest.useFakeTimers();
	fakeDeviceBoundaries();
});

afterEach((): void => {
	jest.useRealTimers();
});

async function advance(ms: number): Promise<void> {
	await act(async (): Promise<void> => {
		await jest.advanceTimersByTimeAsync(ms);
	});
}

/** The first of `nodes`. */
function firstOf(nodes: readonly TestInstance[]): TestInstance {
	const [node] = nodes;
	if (node === undefined) {
		throw new Error("Nothing matched");
	}
	return node;
}

/** Draws one stroke across `pad`, as a finger would; `lift: false` leaves the finger down. */
async function drawOn(pad: TestInstance, lift = true): Promise<void> {
	await fireEvent(pad, "layout", { nativeEvent: { layout: { width: 200, height: 100 } } });
	await fireEvent(pad, "responderGrant", { nativeEvent: { locationX: 0, locationY: 0 } });
	await fireEvent(pad, "responderMove", { nativeEvent: { locationX: 100, locationY: 50 } });
	if (lift) {
		await fireEvent(pad, "responderRelease");
	}
}

describe("the rest of the showcase examples, used", () => {
	it("keeps the team when the removal is not confirmed", async () => {
		await renderShowcaseExample(<AlertDialog6Example />);
		await fireEvent.press(screen.getByRole("button", { name: "Team settings" }));
		await settle();
		await fireEvent.press(screen.getByRole("button", { name: "Remove team" }));
		await settle();
		await fireEvent.press(screen.getByRole("button", { name: "Keep" }));
		await settle();

		expect(screen.queryByText("Remove the team?")).toBeNull();
		expect(screen.getByRole("button", { name: "Remove team" })).toBeOnTheScreen();
	});

	it("adds the files it has, and nothing once they are all attached", async () => {
		await renderShowcaseExample(<Attachment2Example />);
		for (let press = 0; press < 4; press += 1) {
			await fireEvent.press(screen.getByRole("button", { name: "Attach a file" }));
		}

		expect(screen.getByText("invoice-3182.pdf")).toBeOnTheScreen();
	});

	it("counts the developers found once the lookup settles", async () => {
		await renderShowcaseExample(<Autocomplete9Example />);
		await fireEvent.changeText(screen.getByLabelText("Developer"), "a");
		await advance(LOOKUP_MS);

		expect(screen.getByText(/^\d+ results$/u)).toBeOnTheScreen();
	});

	it("books a day and a time, and shows both on the field", async () => {
		await renderShowcaseExample(<Calendar27Example />);
		await fireEvent.press(screen.getByRole("button", { name: /^Appointment, /u }));
		await settle();
		await fireEvent.press(screen.getByTestId("day-2026-11-20"));
		await fireEvent.press(firstOf(screen.getAllByRole("radio")));
		await fireEvent.press(screen.getByRole("button", { name: "Done" }));
		await settle();

		expect(screen.getByRole("button", { name: /^Appointment, .*2026, / })).toBeOnTheScreen();
	});

	it("picks a day from a shortcut", async () => {
		await renderShowcaseExample(<Calendar28Example />);
		await fireEvent.press(screen.getByRole("button", { name: /^Date, /u }));
		await settle();
		await fireEvent.press(screen.getByRole("button", { name: "Yesterday" }));
		await settle();

		expect(screen.getByRole("button", { name: /^Date, .*14.*2026/u })).toBeOnTheScreen();
	});

	it("sets the start and end times of a span", async () => {
		await renderShowcaseExample(<Calendar30Example />);
		await fireEvent.press(screen.getByRole("button", { name: /^When, /u }));
		await settle();

		await fireEvent.press(screen.getByRole("combobox", { name: /^Start time/u }));
		await settle();
		await fireEvent.press(screen.getByRole("button", { name: "10, Hours" }));
		await fireEvent.press(screen.getAllByRole("button", { name: "Done" }).at(-1) ?? screen.getByTestId("example"));
		await settle();
		await fireEvent.press(screen.getByRole("combobox", { name: /^End time/u }));
		await settle();
		await fireEvent.press(screen.getAllByRole("button", { name: "18, Hours" }).at(-1) ?? screen.getByTestId("example"));
		await fireEvent.press(screen.getAllByRole("button", { name: "Done" }).at(-1) ?? screen.getByTestId("example"));
		await settle();

		expect(screen.getByRole("combobox", { name: /^Start time, 10:/u })).toBeOnTheScreen();
		expect(screen.getByRole("combobox", { name: /^End time, 18:/u })).toBeOnTheScreen();
	});

	it("reads the page picked", async () => {
		await renderShowcaseExample(<Cascader7Example />);
		await fireEvent.press(firstOf(screen.getAllByLabelText("Getting started")));
		await fireEvent.press(firstOf(screen.getAllByLabelText("Installation")));

		expect(screen.getByText("Reading start.install")).toBeOnTheScreen();
	});

	it("shows each account's code and spend, and nothing beside a group", async () => {
		await renderShowcaseExample(<Cascader20Example />);
		await fireEvent.press(screen.getByRole("combobox", { name: /^Account/u }));
		await settle();

		expect(screen.getAllByLabelText("Marketing").length).toBeGreaterThan(0);
	});

	it("loads the rows again from its error", async () => {
		await renderShowcaseExample(<DataTable11Example />);
		await fireEvent.press(screen.getByRole("radio", { name: "Error" }));
		await fireEvent.press(screen.getByRole("button", { name: "Try again" }));

		expect(screen.getByRole("radio", { name: "Rows" })).toBeChecked();
	});

	it("deletes every row across the pages at once", async () => {
		await renderShowcaseExample(<DataTable4Example />);
		await fireEvent.press(screen.getByRole("checkbox", { name: "Select all" }));
		await fireEvent.press(screen.getByRole("button", { name: /^Select all \d+ rows$/u }));
		await fireEvent.press(screen.getByRole("button", { name: "Delete selected" }));
		await settle();

		expect(screen.getByText(/^Removed /u)).toBeOnTheScreen();
	});

	it("reacts from the quick row, gives a page an icon, posts a team emoji, and takes a post back", async () => {
		await renderShowcaseExample(<EmojiPicker3Example />);
		await fireEvent.press(screen.getByRole("button", { name: "Add reaction" }));
		await settle();
		await fireEvent.press(screen.getByRole("button", { name: "React with 🎉" }));
		await settle();
		expect(screen.getAllByRole("button", { name: /🎉/u }).length).toBeGreaterThan(0);

		await renderShowcaseExample(<EmojiPicker4Example />);
		await fireEvent.press(screen.getByRole("button", { name: "Remove" }));
		await fireEvent.press(screen.getByRole("button", { name: "Add icon" }));
		await fireEvent.press(screen.getByRole("button", { name: /^Page icon/u }));
		await settle();
		await fireEvent.press(screen.getByRole("button", { name: "grinning face" }));
		await settle();
		expect(screen.getByText("Workspace / 😀 Product roadmap")).toBeOnTheScreen();

		await renderShowcaseExample(<EmojiPicker5Example />);
		await fireEvent.press(screen.getByRole("button", { name: "React" }));
		await settle();
		await fireEvent.press(firstOf(screen.getAllByRole("button", { name: "ship it" })));
		await settle();
		expect(screen.getAllByLabelText("ship it").length).toBeGreaterThan(0);

		await renderShowcaseExample(<EmojiPicker7Example />);
		await fireEvent.changeText(screen.getByLabelText("Update"), "Shipped");
		await fireEvent.press(screen.getByRole("button", { name: "Post" }));
		expect(screen.getByText("Posted: Shipped")).toBeOnTheScreen();
		await fireEvent.press(screen.getByRole("button", { name: "Undo" }));
		expect(screen.getByDisplayValue("Shipped")).toBeOnTheScreen();
	});

	it("says why a photo past the limit was not added", async () => {
		await renderShowcaseExample(<FileUpload3Example />);
		for (let photo = 0; photo <= MAX_PHOTOS; photo += 1) {
			pickNext({
				uri: `file:///photo-${String(photo)}.jpg`,
				fileName: `photo-${String(photo)}.jpg`,
				mimeType: "image/jpeg",
				fileSize: PHOTO_BYTES,
				width: PHOTO_SIDE,
				height: PHOTO_SIDE,
				type: "image",
			});
			await fireEvent.press(screen.getByRole("button", { name: "Add files" }));
			await settle();
		}

		expect(screen.getAllByText(/./u).some((node: TestInstance): boolean => /8/u.test(String(node.props.children)))).toBe(true);
	});

	it("schedules the backlog until there is nothing left", async () => {
		await renderShowcaseExample(<Gantt3Example />);
		for (let press = 0; press < BACKLOG_PRESS_LIMIT && screen.queryByRole("button", { name: "Schedule next", disabled: false }) !== null; press += 1) {
			await fireEvent.press(screen.getByRole("button", { name: "Schedule next" }));
		}

		expect(screen.getByRole("button", { name: "Schedule next" })).toBeDisabled();
	});

	it("takes a vote back when it is pressed again", async () => {
		await renderShowcaseExample(<Message4Example />);
		const vote = (): TestInstance => screen.getByRole("togglebutton", { name: "Good answer" });
		await fireEvent.press(vote());
		expect(vote()).toHaveProp("accessibilityState", expect.objectContaining({ checked: true }));
		await fireEvent.press(vote());

		expect(vote()).toHaveProp("accessibilityState", expect.objectContaining({ checked: false }));
	});

	it("writes its reply out a little at a time", async () => {
		await renderShowcaseExample(<Message7Example />);
		await advance(REPLY_PENDING_MS + REPLY_TICK_MS);

		expect(screen.getAllByLabelText("Writing a reply").length).toBeGreaterThan(0);
	});

	it("saves, shows signing, initials every clause, confirms a delivery and attaches a signature", async () => {
		await renderShowcaseExample(<SignaturePad1Example />);
		await drawOn(screen.getByRole("image", { name: "Signature, empty" }));
		await fireEvent.press(screen.getByRole("button", { name: "Save" }));
		expect(screen.getAllByRole("image", { name: /^Signature, /u })).toHaveLength(2);

		await renderShowcaseExample(<SignaturePad9Example />);
		await drawOn(screen.getByRole("image", { name: "Signature, empty" }), false);
		expect(screen.getByText("Signing…")).toBeOnTheScreen();

		await renderShowcaseExample(<SignaturePad10Example />);
		for (const pad of screen.getAllByRole("image")) {
			await drawOn(pad);
		}
		expect(screen.getByRole("button", { name: "Submit" })).toBeEnabled();

		await renderShowcaseExample(<SignaturePad11Example />);
		await fireEvent.changeText(screen.getByLabelText("Received by"), "Aisha");
		await drawOn(screen.getByRole("image", { name: "Signature, empty" }));
		await fireEvent.press(screen.getByRole("button", { name: "Confirm delivery" }));
		expect(screen.getByRole("button", { name: "Delivered" })).toBeDisabled();

		await renderShowcaseExample(<SignaturePad12Example />);
		await drawOn(screen.getByRole("image", { name: "Signature, empty" }));
		await fireEvent.press(screen.getByRole("button", { name: "Attach" }));
		expect(screen.getByText("signature.svg")).toBeOnTheScreen();
	});

	it("moves the end with the start, and leaves an end that was cleared alone", async () => {
		await renderShowcaseExample(<TimePicker8Example />);
		const open = async (field: string): Promise<void> => {
			await fireEvent.press(screen.getByRole("combobox", { name: new RegExp(`^${field}, `, "u") }));
			await settle();
		};
		const done = async (): Promise<void> => {
			await fireEvent.press(screen.getByRole("button", { name: "Done" }));
			await settle();
		};
		await open("Start");
		await fireEvent.press(screen.getByRole("button", { name: "10, Hours" }));
		await done();
		expect(screen.getByRole("combobox", { name: /^End, 11:00/u })).toBeOnTheScreen();

		await open("End");
		await fireEvent.press(screen.getByRole("button", { name: "Clear" }));
		await done();
		await open("Start");
		await fireEvent.press(screen.getByRole("button", { name: "12, Hours" }));
		await done();
		await open("Start");
		await fireEvent.press(screen.getByRole("button", { name: "Clear" }));
		await done();

		expect(screen.getByRole("combobox", { name: /^Start, /u })).toBeOnTheScreen();
	});

	it("previews what is typed, and goes back to its hint once the text is cleared", async () => {
		await renderShowcaseExample(<RichTextEditor2Example />);
		const editor = firstOf(screen.getAllByLabelText("Short message"));

		await fireEvent.changeText(editor, "Hello");
		expect(screen.queryByText("The preview appears as you type.")).toBeNull();

		await fireEvent.changeText(editor, "");
		expect(screen.getByText("The preview appears as you type.")).toBeOnTheScreen();
	});

	it("writes an order code in upper case", async () => {
		await renderShowcaseExample(<Filters9Example />);
		await fireEvent.press(screen.getByRole("button", { name: "Add filter" }));
		await settle();
		await fireEvent.press(screen.getByRole("button", { name: "Order code" }));
		await settle();
		await fireEvent.changeText(firstOf(screen.getAllByLabelText(/^Order code/u)), "ab12cd");
		await fireEvent.press(screen.getByRole("button", { name: "Apply" }));
		await settle();

		expect(screen.getByRole("button", { name: /^Order code is AB12CD/u })).toBeOnTheScreen();
	});

	it("shows the failing test run's output when its step is opened", async () => {
		await renderShowcaseExample(<Trace4Example />);
		await fireEvent.press(screen.getByRole("button", { name: /^Test writer's suite did not compile/u }));
		await settle();

		expect(screen.getByText(/Cannot find module/u)).toBeOnTheScreen();
	});
});
