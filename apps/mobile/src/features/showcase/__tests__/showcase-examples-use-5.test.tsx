import { act, fireEvent, screen } from "@testing-library/react-native";
import * as React from "react";

import { pickNext } from "../../../../test/expo-document-picker-fake";
import { fakeDeviceBoundaries, renderShowcaseExample, settle } from "../../../../test/showcase-example";
import { Attachment6Example } from "../examples/attachment/attachment-6";
import { Calendar25Example } from "../examples/calendar/calendar-25";
import { Calendar29Example } from "../examples/calendar/calendar-29";
import { DataGrid28Example } from "../examples/data-grid/data-grid-28";
import { Drawer5Example } from "../examples/drawer/drawer-5";
import { FileType8Example } from "../examples/file-type/file-type-8";
import { MessageScroller6Example } from "../examples/message-scroller/message-scroller-6";
import { sampleTurns } from "../examples/message-scroller/message-scroller-sample";
import { SignaturePad8Example } from "../examples/signature-pad/signature-pad-8";

/** How long data-grid-28 takes to "fetch" a page. */
const FEED_LATENCY_MS = 600;
/** message-scroller-6's conversation, laid out a turn every `TURN_HEIGHT` pt in a viewport this tall. */
const TRANSCRIPT_TURNS = 7;
const TURN_HEIGHT = 200;
const VIEWPORT_HEIGHT = 300;

beforeEach((): void => {
	jest.useFakeTimers();
	fakeDeviceBoundaries();
});

afterEach((): void => {
	jest.useRealTimers();
});

describe("more showcase examples, used", () => {
	it("appends a page each time the feed's end is reached, until every record is loaded", async () => {
		await renderShowcaseExample(<DataGrid28Example />);
		const list = screen.getByTestId("feed-list");

		for (let page = 0; page < 3; page += 1) {
			await fireEvent(list, "endReached");
			await act(async (): Promise<void> => {
				await jest.advanceTimersByTimeAsync(FEED_LATENCY_MS);
			});
		}

		expect(screen.getByText("All records loaded")).toBeOnTheScreen();
	});

	it("retries a failed upload, then empties the queue", async () => {
		await renderShowcaseExample(<FileType8Example />);
		expect(screen.getByText("1 of 4 uploaded, 1 failed")).toBeOnTheScreen();

		await fireEvent.press(screen.getByRole("button", { name: "Retry upload of brand-assets.zip" }));
		expect(screen.getByText("2 of 4 uploaded")).toBeOnTheScreen();

		await fireEvent.press(screen.getByRole("button", { name: "Remove vendor-contract-2027.pdf" }));
		await fireEvent.press(screen.getByRole("button", { name: "Remove brand-assets.zip" }));
		await fireEvent.press(screen.getByRole("button", { name: "Cancel upload of q4-forecast.xlsx" }));
		await fireEvent.press(screen.getByRole("button", { name: "Cancel upload of onboarding-walkthrough.mov" }));
		expect(screen.getByText("No files in the queue.")).toBeOnTheScreen();
	});

	it("follows the question being read, and steps to the ones around it", async () => {
		await renderShowcaseExample(<MessageScroller6Example />);
		expect(screen.getByRole("button", { name: "Previous question" })).toBeDisabled();
		await fireEvent.press(screen.getByRole("button", { name: "Next question" }));

		// Lay every turn out, as the native layout pass would, then scroll the reader into the second.
		const turns = sampleTurns(TRANSCRIPT_TURNS);
		for (const [index, turn] of turns.entries()) {
			const [question] = screen.getAllByText(turn.question, { includeHiddenElements: true });
			expect(question).toBeDefined();
			await fireEvent(question ?? screen.getByTestId("example"), "layout", { nativeEvent: { layout: { x: 0, y: index * TURN_HEIGHT, width: 320, height: TURN_HEIGHT } } });
		}
		const viewport = screen.getByLabelText("Conversation");
		await fireEvent(viewport, "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 320, height: VIEWPORT_HEIGHT } } });
		await fireEvent.scroll(viewport, {
			nativeEvent: {
				contentOffset: { x: 0, y: TURN_HEIGHT + TURN_HEIGHT / 2 },
				layoutMeasurement: { width: 320, height: VIEWPORT_HEIGHT },
				contentSize: { width: 320, height: turns.length * TURN_HEIGHT },
			},
		});
		await settle();
		expect(screen.getByText("Question 2 of 7")).toBeOnTheScreen();

		await fireEvent.press(screen.getByRole("button", { name: "Previous question" }));
		await fireEvent.press(screen.getByRole("button", { name: "Next question" }));
		await settle();
		expect(screen.getByRole("button", { name: "Previous question" })).toBeEnabled();
	});

	it("applies a picked range and shows it on the button", async () => {
		await renderShowcaseExample(<Calendar25Example />);
		await fireEvent.press(screen.getByRole("button", { name: "Pick a date range" }));
		await settle();

		await fireEvent.press(screen.getByTestId("day-2027-12-20"));
		await fireEvent.press(screen.getByTestId("day-2027-12-22"));
		await fireEvent.press(screen.getByRole("button", { name: "Apply" }));
		await settle();

		expect(screen.getByText("Tap to change the range.")).toBeOnTheScreen();
		expect(screen.getByRole("button", { name: "20 December 2027 – 22 December 2027" })).toBeOnTheScreen();
	});

	it("sets a range from a shortcut", async () => {
		await renderShowcaseExample(<Calendar29Example />);
		await fireEvent.press(screen.getByRole("button", { name: /^Date range, /u }));
		await settle();

		await fireEvent.press(screen.getByRole("button", { name: "Yesterday" }));
		await fireEvent.press(screen.getByRole("button", { name: "Done" }));
		await settle();

		expect(screen.getByRole("button", { name: "Date range, 14 Nov 2026 – 14 Nov 2026" })).toBeOnTheScreen();

		// A first tap starts a new range: until its end is picked, the field shows none.
		await fireEvent.press(screen.getByRole("button", { name: /^Date range, /u }));
		await settle();
		await fireEvent.press(screen.getByTestId("day-2026-11-10"));
		expect(screen.getByRole("button", { name: "Done" })).toBeDisabled();
		expect(screen.getByRole("button", { name: "Date range, none picked" })).toBeOnTheScreen();
	});

	it("lists the files picked, an image with its preview and a file of no known size at the smallest size, and leaves the tray alone when the picker is closed", async () => {
		await renderShowcaseExample(<Attachment6Example />);
		await fireEvent.press(screen.getByRole("button", { name: "Choose files" }));
		await settle();
		expect(screen.queryByText("receipt.png")).toBeNull();

		pickNext({ uri: "file:///cache/receipt.png", name: "receipt.png", mimeType: "image/png", lastModified: 0 });
		await fireEvent.press(screen.getByRole("button", { name: "Choose files" }));
		await settle();

		expect(screen.getByText("receipt.png")).toBeOnTheScreen();
		expect(screen.getByText("1 KB")).toBeOnTheScreen();
	});

	it("opens the drawer from an edge and closes it", async () => {
		await renderShowcaseExample(<Drawer5Example />);
		await fireEvent.press(screen.getByRole("button", { name: "left" }));
		await settle();
		expect(screen.getByText("From the left")).toBeOnTheScreen();

		// The backdrop: a screen reader skips it (the panel is modal), a tap outside the panel lands on it.
		const close = screen.getAllByRole("button", { name: "Close", includeHiddenElements: true }).at(-1);
		expect(close).toBeDefined();
		await fireEvent.press(close ?? screen.getByTestId("example"));
		await settle();

		expect(screen.queryByText("From the left")).toBeNull();
	});

	it("keeps a signature drawn in the dialog once it is saved", async () => {
		await renderShowcaseExample(<SignaturePad8Example />);
		await fireEvent.press(screen.getByRole("button", { name: "Add signature" }));
		await settle();

		const pad = screen.getByRole("image", { name: "Signature, empty" });
		await fireEvent(pad, "layout", { nativeEvent: { layout: { width: 200, height: 100 } } });
		await fireEvent(pad, "responderGrant", { nativeEvent: { locationX: 0, locationY: 0 } });
		await fireEvent(pad, "responderMove", { nativeEvent: { locationX: 100, locationY: 50 } });
		await fireEvent(pad, "responderRelease");
		await fireEvent.press(screen.getByRole("button", { name: "Save" }));
		await settle();

		expect(screen.getByRole("button", { name: "Change signature" })).toBeOnTheScreen();
	});
});
