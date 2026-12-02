import { fireEvent, render, screen } from "@testing-library/react-native";
import * as React from "react";
import { Linking } from "react-native";
import { type Metrics, SafeAreaProvider } from "react-native-safe-area-context";

import { MarkdownBody, type MarkdownImageLoader } from "../markdown-body";

/** A phone with a notch and a home indicator: a picture opens full screen inside these insets. */
const PHONE_METRICS: Metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, right: 0, bottom: 34, left: 0 } };

function onPhone(body: React.JSX.Element): React.JSX.Element {
	return <SafeAreaProvider initialMetrics={PHONE_METRICS}>{body}</SafeAreaProvider>;
}

const SOURCE = [
	"# One",
	"## Two",
	"### Three",
	"#### Four",
	"##### Five",
	"###### Six",
	"",
	"Some **bold**, _soft_, ~~gone~~ and `code`, a [site](https://example.com) and a [local](./notes.md) link.",
	"",
	"```ts",
	"const answer = 42;",
	"```",
	"",
	"```",
	"plain",
	"```",
	"",
	"> Quoted",
	"",
	"3. Third",
	"4. Fourth",
	"",
	"- Bullet",
	"- [x] Done task",
	"- [ ] Open task",
	"",
	"---",
	"",
	"| Name | Role |",
	"| --- | --- |",
	"| Ada | Engineer |",
	"| ![chart](https://example.com/chart.png) | ![](https://example.com/blank.png) |",
	"",
	"![Diagram](https://example.com/diagram.png)",
	"",
	"Line one<br>line two",
].join("\n");

describe("MarkdownBody", () => {
	it("draws every kind of block and inline content", async () => {
		await render(onPhone(<MarkdownBody source={SOURCE} testID="body" />));

		expect(screen.getByTestId("body")).toBeOnTheScreen();
		expect(screen.getAllByRole("header")).toHaveLength(6);
		expect(screen.getByText("bold")).toBeOnTheScreen();
		expect(screen.getByLabelText("ts code")).toBeOnTheScreen();
		expect(screen.getByLabelText("Code")).toBeOnTheScreen();
		expect(screen.getByText("3.")).toBeOnTheScreen();
		expect(screen.getByText("•")).toBeOnTheScreen();
		expect(screen.getByLabelText("Done")).toBeOnTheScreen();
		expect(screen.getByLabelText("Not done")).toBeOnTheScreen();
		expect(screen.getByLabelText("Engineer")).toBeOnTheScreen();
		expect(screen.getByText("local")).toBeOnTheScreen();
	});

	it("opens a web link in the browser, and names a picture inside a table cell by its description", async () => {
		const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
		await render(onPhone(<MarkdownBody source={SOURCE} />));

		await fireEvent.press(screen.getByText("site"));
		expect(openURL).toHaveBeenCalledWith("https://example.com");
		await fireEvent.press(screen.getByText("Image: chart"));
		expect(openURL).toHaveBeenLastCalledWith("https://example.com/chart.png");
		expect(screen.getByText("Image")).toBeOnTheScreen();
	});

	it("opens nothing for a link that is not on the web", async () => {
		const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
		await render(<MarkdownBody source="[run](javascript:alert(1))" />);

		await fireEvent.press(screen.getByText("run"));

		expect(openURL).not.toHaveBeenCalled();
	});

	it("keeps quiet when the browser cannot open a link", async () => {
		const openURL = jest.spyOn(Linking, "openURL").mockRejectedValue(new Error("No browser"));
		await render(<MarkdownBody source="[site](https://example.com)" />);

		await fireEvent.press(screen.getByText("site"));

		expect(openURL).toHaveBeenCalledTimes(1);
	});

	it("loads pictures from where the caller says", async () => {
		const sourceFor = jest.fn((href: string): { readonly uri: string } => ({ uri: `${href}?signed` }));
		const images: MarkdownImageLoader = { sourceFor };
		await render(onPhone(<MarkdownBody source="![Diagram](https://example.com/diagram.png)" images={images} />));

		expect(sourceFor).toHaveBeenCalledWith("https://example.com/diagram.png");
	});

	it("says there is no description for an empty body, in the caller's words when given", async () => {
		const view = await render(<MarkdownBody source="  " />);
		expect(screen.getByText("No description provided.")).toBeOnTheScreen();

		await view.rerender(<MarkdownBody source="" emptyMessage="Nothing written." />);
		expect(screen.getByText("Nothing written.")).toBeOnTheScreen();
	});
});
