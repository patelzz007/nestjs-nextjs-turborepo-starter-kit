import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import { ReactionBar, type ReactionChoice } from "../reaction-bar";

type Key = "thumbsUp" | "heart" | "rocket";

const CHOICES: readonly ReactionChoice<Key>[] = [
	{ key: "thumbsUp", emoji: "👍", name: "Thumbs up" },
	{ key: "heart", emoji: "❤️", name: "Heart" },
];

describe("ReactionBar", () => {
	it("draws nothing for a comment with no reactions that cannot take any", async () => {
		await render(<ReactionBar reactions={[]} choices={CHOICES} testID="bar" />);

		expect(screen.queryByTestId("bar")).toBeNull();
	});

	it("leaves out a reaction it has no emoji for", async () => {
		await render(
			<ReactionBar
				reactions={[
					{ key: "rocket", count: 2, mine: false },
					{ key: "heart", count: 1, mine: true },
				]}
				choices={CHOICES}
				testID="bar"
			/>,
		);

		expect(screen.getByTestId("bar")).toBeOnTheScreen();
		expect(screen.queryByText("🚀")).toBeNull();
		expect(screen.getByText("❤️")).toBeOnTheScreen();
	});

	it("closes the picker without changing anything when it is dismissed", async () => {
		const onToggle = jest.fn();
		await render(<ReactionBar reactions={[]} choices={CHOICES} onToggle={onToggle} />);

		await fireEvent.press(screen.getByRole("button", { name: "Add a reaction" }));
		expect(await screen.findByTestId("reaction-picker")).toBeOnTheScreen();
		await fireEvent.press(screen.getByRole("button", { name: "Close add a reaction" }));

		await waitFor(() => {
			expect(screen.queryByTestId("reaction-picker")).toBeNull();
		});
		expect(onToggle).not.toHaveBeenCalled();
	});
});
