import { fireEvent, render, screen } from "@testing-library/react-native";
import * as React from "react";
import { Linking } from "react-native";
import { type Metrics, SafeAreaProvider } from "react-native-safe-area-context";

import type { MarkdownImage } from "../../lib/markdown";
import { MarkdownPicture, type MarkdownPictureProps } from "../markdown-picture";

/** A phone with a notch and a home indicator: a picture opens full screen inside these insets. */
const PHONE_METRICS: Metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, right: 0, bottom: 34, left: 0 } };

const CHART: MarkdownImage = { href: "https://example.com/chart.png", alt: "Chart", width: null, height: null };

function picture(props: Partial<MarkdownPictureProps> = {}): React.JSX.Element {
	return (
		<SafeAreaProvider initialMetrics={PHONE_METRICS}>
			<MarkdownPicture image={CHART} source={{ uri: CHART.href }} link={null} {...props} />
		</SafeAreaProvider>
	);
}

describe("MarkdownPicture", () => {
	it("takes its shape from the picture once it has loaded, and is named Image when it has no description", async () => {
		await render(picture({ image: { ...CHART, alt: "  " } }));
		const image = screen.getByTestId("markdown-picture-image");

		await fireEvent(image, "load", { nativeEvent: { source: { width: 400, height: 200 } } });

		expect(screen.getByRole("imagebutton", { name: "Image" })).toBeOnTheScreen();
		expect(screen.getByTestId("markdown-picture-image")).toHaveStyle({ aspectRatio: 2, maxWidth: 400 });
	});

	it("waits for the picture's own shape when its size is only half given", async () => {
		await render(picture({ image: { ...CHART, width: 400, height: null } }));

		expect(screen.getByTestId("markdown-picture-image")).not.toHaveStyle({ maxWidth: 400 });
	});

	it("opens the picture full screen, and closes it", async () => {
		await render(picture());

		await fireEvent.press(screen.getByRole("imagebutton", { name: "Chart" }));
		expect(screen.getByTestId("image-viewer-image")).toBeOnTheScreen();
		await fireEvent.press(screen.getByRole("button", { name: "Close image" }));

		expect(screen.queryByTestId("image-viewer-image")).toBeNull();
	});

	it("offers a picture that cannot load in the browser", async () => {
		const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
		await render(picture());

		await fireEvent(screen.getByTestId("markdown-picture-image"), "error", { nativeEvent: { error: "403" } });
		await fireEvent.press(screen.getByRole("link", { name: "Open in browser" }));

		expect(openURL).toHaveBeenCalledWith(CHART.href);
	});

	it("opens nothing until it is known where the picture loads from", async () => {
		await render(picture({ source: null }));

		await fireEvent.press(screen.getByRole("imagebutton", { name: "Chart" }));

		expect(screen.getByTestId("markdown-picture-pending")).toBeOnTheScreen();
		expect(screen.queryByTestId("image-viewer-image")).toBeNull();
	});

	it("opens the author's link for a linked picture, and only a web link", async () => {
		const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
		const view = await render(picture({ link: "https://example.com/badge" }));

		await fireEvent.press(screen.getByRole("link", { name: "Chart" }));
		expect(openURL).toHaveBeenCalledWith("https://example.com/badge");

		await view.rerender(picture({ link: "javascript:alert(1)" }));
		await fireEvent.press(screen.getByRole("link", { name: "Chart" }));
		expect(openURL).toHaveBeenCalledTimes(1);
	});

	it("keeps quiet when the browser cannot open the author's link", async () => {
		const openURL = jest.spyOn(Linking, "openURL").mockRejectedValue(new Error("No browser"));
		await render(picture({ link: "https://example.com/badge" }));

		await fireEvent.press(screen.getByRole("link", { name: "Chart" }));

		expect(openURL).toHaveBeenCalledWith("https://example.com/badge");
		expect(screen.getByRole("link", { name: "Chart" })).toBeOnTheScreen();
	});

	it("says a picture that cannot load can't be shown, offering no browser for an address that is not on the web", async () => {
		const onFailed = jest.fn();
		await render(picture({ image: { ...CHART, href: "./local.png" }, source: { uri: "./local.png" }, onFailed }));

		await fireEvent(screen.getByTestId("markdown-picture-image"), "error", { nativeEvent: { error: "404" } });

		expect(screen.getByText("Chart can't be shown here.")).toBeOnTheScreen();
		expect(screen.queryByRole("link", { name: "Open in browser" })).toBeNull();
		expect(onFailed).toHaveBeenCalledWith({ uri: "./local.png" });
	});
});
