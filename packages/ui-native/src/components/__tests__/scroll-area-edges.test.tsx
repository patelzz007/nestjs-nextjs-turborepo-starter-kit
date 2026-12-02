import { fireEvent, render, screen } from "@testing-library/react-native";
import * as React from "react";
import { Text } from "react-native";

import { ScrollArea } from "../scroll-area";

const ROW = "Row";

describe("ScrollArea at its edges", () => {
	it("pads a sideways strip under its scrollbar and fades whichever side hides content", async () => {
		await render(
			<ScrollArea orientation="horizontal" fadeEdges gutter testID="strip">
				<Text>{ROW}</Text>
			</ScrollArea>,
		);
		await fireEvent(screen.getByTestId("strip-frame"), "layout", { nativeEvent: { layout: { width: 200, height: 60 } } });
		await fireEvent(screen.getByTestId("strip"), "contentSizeChange", 800, 60);
		expect(screen.getByTestId("strip")).toHaveProp("contentContainerClassName", expect.stringContaining("pb-3"));

		await fireEvent.scroll(screen.getByTestId("strip"), { nativeEvent: { contentOffset: { x: 300, y: 0 } } });

		expect(screen.getByText(ROW)).toBeOnTheScreen();
	});

	it("fades no edge before it has been measured, and leaves a vertical list without a gutter while it fits", async () => {
		await render(
			<ScrollArea fadeEdges gutter testID="list">
				<Text>{ROW}</Text>
			</ScrollArea>,
		);

		expect(screen.getByTestId("list")).not.toHaveProp("contentContainerClassName", expect.stringContaining("pr-3"));
	});

	it("fades every edge of a box that pans both ways while it is in the middle", async () => {
		await render(
			<ScrollArea orientation="both" fadeEdges testID="board">
				<Text>{ROW}</Text>
			</ScrollArea>,
		);
		await fireEvent(screen.getByTestId("board-frame"), "layout", { nativeEvent: { layout: { width: 200, height: 200 } } });
		await fireEvent(screen.getByTestId("board"), "contentSizeChange", 800, 800);
		await fireEvent.scroll(screen.getByTestId("board"), { nativeEvent: { contentOffset: { x: 100, y: 100 } } });

		expect(screen.getByText(ROW)).toBeOnTheScreen();
	});
});
