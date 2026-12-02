import { fireEvent, screen } from "@testing-library/react-native";
import * as React from "react";

import { pickNext } from "../../../../test/expo-image-picker-fake";
import { fakeDeviceBoundaries, renderShowcaseExample, settle } from "../../../../test/showcase-example";
import { ButtonGroup44Example } from "../examples/button-group/button-group-44";
import { Dialog8Example } from "../examples/dialog/dialog-8";
import { FileUpload4Example } from "../examples/file-upload/file-upload-4";
import { TimePicker13Example } from "../examples/time-picker/time-picker-13";

const PHOTO_BYTES = 2_400_000;
const PHOTO_WIDTH = 1600;
const PHOTO_HEIGHT = 900;

beforeEach((): void => {
	jest.useFakeTimers();
	fakeDeviceBoundaries();
});

afterEach((): void => {
	jest.useRealTimers();
});

describe("still more showcase examples, used", () => {
	it("saves the cookie choices made, or accepts them all", async () => {
		await renderShowcaseExample(<Dialog8Example />);
		await fireEvent.press(screen.getByRole("button", { name: "Cookie settings" }));
		await settle();
		await fireEvent.press(screen.getByRole("switch", { name: "Personalization" }));
		expect(screen.getByRole("switch", { name: "Personalization" })).toBeChecked();
		await fireEvent.press(screen.getByRole("button", { name: "Save preferences" }));
		await settle();
		expect(screen.queryByRole("button", { name: "Save preferences" })).toBeNull();

		await fireEvent.press(screen.getByRole("button", { name: "Cookie settings" }));
		await settle();
		expect(screen.getByRole("switch", { name: "Personalization" })).toBeChecked();
		await fireEvent.press(screen.getByRole("button", { name: "Accept all" }));
		await settle();
		expect(screen.queryByRole("button", { name: "Accept all" })).toBeNull();
	});

	it("opens a photo of the gallery full size, and closes it", async () => {
		await renderShowcaseExample(<FileUpload4Example />);
		pickNext({ uri: "file:///cover.jpg", fileName: "cover.jpg", mimeType: "image/jpeg", fileSize: PHOTO_BYTES, width: PHOTO_WIDTH, height: PHOTO_HEIGHT, type: "image" });
		await fireEvent.press(screen.getByRole("button", { name: "Add photos" }));
		await settle();

		await fireEvent.press(screen.getByRole("imagebutton", { name: "Open cover.jpg" }));
		await settle();
		expect(screen.getAllByLabelText("cover.jpg")).toHaveLength(2);

		const [backdrop] = screen.getAllByRole("button", { name: "Close", includeHiddenElements: true });
		expect(backdrop).toBeDefined();
		await fireEvent.press(backdrop ?? screen.getByTestId("example"));
		await settle();
		expect(screen.getAllByLabelText("cover.jpg")).toHaveLength(1);
	});

	it("schedules once both a day and a time are picked", async () => {
		await renderShowcaseExample(<TimePicker13Example />);
		expect(screen.getByRole("button", { name: "Schedule" })).toBeDisabled();

		await fireEvent.press(screen.getByRole("button", { name: "10, Hours" }));
		await fireEvent.press(screen.getByRole("button", { name: /^Day/u }));
		await settle();
		await fireEvent.press(screen.getByTestId("day-2026-11-20"));
		await settle();

		expect(screen.getByText(/^Scheduled for 2026-11-20 at 10:/u)).toBeOnTheScreen();
		expect(screen.getByRole("button", { name: "Schedule" })).toBeEnabled();
	});

	it("steps to the next stage of the pipeline", async () => {
		await renderShowcaseExample(<ButtonGroup44Example />);
		await fireEvent.press(screen.getByRole("button", { name: "Next stage" }));

		expect(screen.getByRole("button", { name: /^Proposal/u })).toBeOnTheScreen();
	});
});
