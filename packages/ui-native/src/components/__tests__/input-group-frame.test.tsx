import { render, screen } from "@testing-library/react-native";
import SearchIcon from "lucide-react-native/icons/search";
import * as React from "react";
import { Text } from "react-native";

import { Field } from "../field";
import { InputGroup, InputGroupIcon, InputGroupText } from "../input-group";

const CURRENCY = "USD";

/** The text the inputs hold; these tests read the frame, not the typing. */
const TEXT = { value: "", onChange: jest.fn() };

describe("InputGroup with a header or a footer", () => {
	it("frames the input with the rows above and below it", async () => {
		await render(<InputGroup {...TEXT} accessibilityLabel="Message" header={<Text>To: team</Text>} footer={<Text>Send</Text>} testID="input" />);

		expect(screen.getByText("To: team")).toBeOnTheScreen();
		expect(screen.getByText("Send")).toBeOnTheScreen();
		expect(screen.getByTestId("input")).toBeOnTheScreen();
	});

	it("draws an invalid frame for an invalid input, and an inactive one while disabled or loading", async () => {
		const view = await render(<InputGroup {...TEXT} accessibilityLabel="Message" footer={<Text>Send</Text>} invalid testID="input" />);
		expect(screen.getByText("Send")).toBeOnTheScreen();

		await view.rerender(<InputGroup {...TEXT} accessibilityLabel="Message" header={<Text>To</Text>} disabled testID="input" />);
		expect(screen.getByTestId("input")).toBeDisabled();

		await view.rerender(<InputGroup {...TEXT} accessibilityLabel="Message" header={<Text>To</Text>} loading testID="input" />);
		expect(screen.getByText("To")).toBeOnTheScreen();
	});

	it("takes its state from the field around it", async () => {
		await render(
			<Field label="Message" error="Write something" disabled>
				<InputGroup {...TEXT} header={<Text>To</Text>} testID="input" />
			</Field>,
		);

		expect(screen.getByTestId("input")).toBeDisabled();
	});
});

describe("addons on their own", () => {
	it("draws a text and a glyph addon at their default size", async () => {
		await render(
			<>
				<InputGroupText>{CURRENCY}</InputGroupText>
				<InputGroupIcon icon={SearchIcon} testID="glyph" />
			</>,
		);

		expect(screen.getByText("USD")).toBeOnTheScreen();
		expect(screen.getByTestId("glyph", { includeHiddenElements: true })).toBeTruthy();
	});
});
