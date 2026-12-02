import { act, fireEvent, screen } from "@testing-library/react-native";
import * as React from "react";

import { failNext } from "../../../../test/expo-document-picker-fake";
import { fakeDeviceBoundaries, renderShowcaseExample, settle } from "../../../../test/showcase-example";
import { DataGrid22Example } from "../examples/data-grid/data-grid-22";
import { DataGrid31Example } from "../examples/data-grid/data-grid-31";
import { DataGrid34Example } from "../examples/data-grid/data-grid-34";
import * as SampleRecords from "../examples/data-grid/data-grid-sample-records";
import { PdfViewer1Example } from "../examples/pdf-viewer/pdf-viewer-1";

/** The clipboard refuses every copy while this is on. */
const mockClipboard = { refuses: false };

jest.mock("expo-clipboard", () => ({
	setStringAsync: (): Promise<boolean> => (mockClipboard.refuses ? Promise.reject(new Error("Clipboard unavailable")) : Promise.resolve(true)),
	getStringAsync: (): Promise<string> => Promise.resolve(""),
}));

/** Long enough for the simulated server to answer. */
const SERVER_MS = 1_000;

beforeEach((): void => {
	jest.useFakeTimers();
	fakeDeviceBoundaries();
	mockClipboard.refuses = false;
});

afterEach((): void => {
	jest.useRealTimers();
});

/** The first of `nodes`. */
function firstOf<T>(nodes: readonly T[]): T {
	const [node] = nodes;
	if (node === undefined) {
		throw new Error("Nothing matched");
	}
	return node;
}

describe("examples when what they call on fails", () => {
	it("keeps the grid's log as it was when the clipboard refuses a copy", async () => {
		await renderShowcaseExample(<DataGrid31Example />);
		mockClipboard.refuses = true;

		await fireEvent.press(firstOf(screen.getAllByRole("button", { name: /^Product, /u })));
		await fireEvent.press(screen.getByRole("button", { name: "Copy" }));
		await settle();

		expect(screen.queryByText(/^Copied /u)).toBeNull();
	});

	it("leaves the notice unchanged when the clipboard refuses an email", async () => {
		await renderShowcaseExample(<DataGrid22Example />);
		mockClipboard.refuses = true;
		const actions = firstOf(screen.getAllByRole("button", { name: /^Actions for /u }));

		await fireEvent.press(actions);
		await settle();
		await fireEvent.press(screen.getByRole("menuitem", { name: "Copy email" }));
		await settle();

		expect(screen.queryByText(/^Copied /u)).toBeNull();
	});

	it("keeps waiting on a server page that fails", async () => {
		jest.spyOn(SampleRecords, "fetchServerPage").mockRejectedValueOnce(new Error("Server down"));
		await renderShowcaseExample(<DataGrid34Example />);
		await act(async (): Promise<void> => {
			await jest.advanceTimersByTimeAsync(SERVER_MS);
		});

		expect(screen.getByTestId("example")).toBeOnTheScreen();
	});

	it("stays on its start when the picker is closed or cannot open", async () => {
		await renderShowcaseExample(<PdfViewer1Example />);
		await fireEvent.press(screen.getByRole("button", { name: "Pick a PDF" }));
		await settle();
		expect(screen.getByRole("button", { name: "Open sample" })).toBeOnTheScreen();

		failNext(new Error("picker unavailable"));
		await fireEvent.press(screen.getByRole("button", { name: "Pick a PDF" }));
		await settle();
		expect(screen.getByRole("button", { name: "Open sample" })).toBeOnTheScreen();
	});
});
