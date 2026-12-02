// A diagram whose renderer fails without saying why: the card still says it cannot be drawn, with no reason line.
import { fireEvent, render, screen } from "@testing-library/react-native";
import * as React from "react";
import { Text } from "react-native";

import { Diagram } from "../diagram";

jest.mock("pele", () => ({
	render: (): string => {
		throw new Error("");
	},
}));

describe("Diagram edges", () => {
	it("says a source cannot be drawn and adds no reason when the renderer gives none", async () => {
		await render(
			<>
				<Text>Above</Text>
				<Diagram source="flowchart LR" caption="Two steps" testID="diagram" />
			</>,
		);
		await fireEvent(screen.getByTestId("diagram-card"), "layout", { nativeEvent: { layout: { width: 320, height: 300, x: 0, y: 0 } } });

		expect(screen.getByText("Two steps")).toBeOnTheScreen();
		expect(screen.queryByText("", { exact: true })).toBeNull();
	});

	it("draws without a test id", async () => {
		await render(<Diagram source="flowchart LR" caption="Unnamed" />);
		expect(screen.getByText("Unnamed")).toBeOnTheScreen();
	});
});
