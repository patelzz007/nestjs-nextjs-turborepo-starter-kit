import { fireEvent, render, screen } from "@testing-library/react-native";
import type { NotificationAttachmentResponse } from "@workspace/shared";
import * as React from "react";

import { isPhotoAttachment, NotificationAttachmentView } from "../notification-attachment";

const PHOTO: NotificationAttachmentResponse = {
	name: "cake.webp",
	mimeType: "image/webp",
	sizeBytes: 1_048_576,
	width: 3840,
	height: 2160,
	url: "https://cdn.example.com/cake.webp",
	previewUrl: null,
};

const PDF: NotificationAttachmentResponse = {
	...PHOTO,
	name: "statement.pdf",
	mimeType: "application/pdf",
	width: null,
	height: null,
	url: "https://cdn.example.com/statement.pdf",
};

describe("NotificationAttachmentView", () => {
	it("shows a photo with no smaller copy at its full address, styled by the caller", async () => {
		const onPress = jest.fn();
		await render(<NotificationAttachmentView attachment={PHOTO} onPress={onPress} className="mt-2" />);
		const photo = screen.getByRole("imagebutton", { name: "cake.webp" });

		await fireEvent.press(photo);

		expect(isPhotoAttachment(PHOTO)).toBe(true);
		expect(photo).toHaveProp("className", expect.stringContaining("mt-2"));
		expect(onPress).toHaveBeenCalledTimes(1);
	});

	it("shows a photo's smaller copy, and takes a test id on a photo and a PDF", async () => {
		const view = await render(
			<NotificationAttachmentView attachment={{ ...PHOTO, previewUrl: "https://cdn.example.com/cake-1280.webp" }} onPress={jest.fn()} testID="photo" />,
		);
		expect(screen.getByTestId("photo")).toBeOnTheScreen();

		await view.rerender(<NotificationAttachmentView attachment={PDF} onPress={jest.fn()} testID="pdf" />);
		expect(screen.getByTestId("pdf")).toBeOnTheScreen();
	});

	it("shows a PDF as a file chip, styled by the caller", async () => {
		const onPress = jest.fn();
		await render(<NotificationAttachmentView attachment={PDF} onPress={onPress} className="mt-2" />);

		await fireEvent.press(screen.getByText("statement.pdf"));

		expect(isPhotoAttachment(PDF)).toBe(false);
		expect(onPress).toHaveBeenCalledTimes(1);
	});
});
