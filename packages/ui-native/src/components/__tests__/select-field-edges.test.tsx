// The selects' less-travelled props: a hidden label, an option drawn with its own leading view, Return with nothing
// to pick, and a multiple select with nothing chosen, an empty error, chips under a test id and a value it lacks.
import { fireEvent, render, screen } from "@testing-library/react-native";
import * as React from "react";
import { Text } from "react-native";

import { MultiSelectField, SelectField, type SelectOption } from "../select-field";

type Fruit = "apple" | "banana";

const OPTIONS: readonly SelectOption<Fruit>[] = [
	{ value: "apple", label: "Apple", leading: <Text>A</Text> },
	{ value: "banana", label: "Banana" },
];

beforeEach((): void => {
	jest.useFakeTimers();
});

afterEach((): void => {
	jest.useRealTimers();
});

describe("SelectField edges", () => {
	it("hides its label on request, draws an option's leading view, and picks nothing on Return when nothing matches", async () => {
		const onChange = jest.fn();
		await render(<SelectField<Fruit> label="Fruit" hideLabel options={OPTIONS} value={null} onChange={onChange} searchable autoHighlight />);
		expect(screen.queryByText("Fruit")).toBeNull();

		await fireEvent.press(screen.getByRole("combobox"));
		expect(screen.getByText("A", { includeHiddenElements: true })).toBeOnTheScreen();
		const search = screen.getByLabelText("Search fruit");
		await fireEvent.changeText(search, "zzz");
		await fireEvent(search, "submitEditing");

		expect(onChange).not.toHaveBeenCalled();
	});
});

describe("MultiSelectField edges", () => {
	it("shows nothing chosen under a hidden label, and no error for an empty one", async () => {
		await render(<MultiSelectField<Fruit> label="Fruit" hideLabel options={OPTIONS} values={[]} onChange={jest.fn()} error="" />);

		expect(screen.queryByText("Fruit")).toBeNull();
		expect(screen.queryByRole("alert")).toBeNull();
	});

	it("draws its chips under its test id, leaving out a value its options lack", async () => {
		await render(<MultiSelectField<Fruit> label="Fruit" options={OPTIONS.slice(0, 1)} values={["apple", "banana"]} onChange={jest.fn()} testID="fruit" />);

		expect(screen.getByTestId("fruit-chips")).toBeOnTheScreen();
		expect(screen.queryByText("Banana")).toBeNull();
	});
});
