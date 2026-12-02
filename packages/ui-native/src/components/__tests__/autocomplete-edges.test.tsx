import { fireEvent, render, screen } from "@testing-library/react-native";
import SearchIcon from "lucide-react-native/icons/search";
import * as React from "react";

import { Autocomplete, type AutocompleteItem } from "../autocomplete";
import { Field } from "../field";

const ITEMS: readonly AutocompleteItem[] = [{ value: "Apple" }, { value: "Apricot" }, { value: "Banana", group: "Tropical" }, { value: "Mango", group: "Tropical" }];

function Controlled(props: Partial<React.ComponentProps<typeof Autocomplete>>): React.JSX.Element {
	const [value, setValue] = React.useState<string>("");
	return <Autocomplete value={value} onChange={setValue} items={ITEMS} {...props} />;
}

describe("Autocomplete at its edges", () => {
	it("keeps ungrouped suggestions together without a heading, and groups the rest under one heading", async () => {
		await render(<Controlled accessibilityLabel="Fruit" showTrigger testID="field" />);

		await fireEvent.press(screen.getByRole("button", { name: "Show suggestions" }));

		expect(screen.getAllByRole("header")).toHaveLength(1);
		expect(screen.getByRole("header", { name: "Tropical" })).toBeOnTheScreen();
		expect(screen.getByRole("button", { name: "Apple" })).toBeOnTheScreen();
		await fireEvent.press(screen.getByRole("button", { name: "Hide suggestions" }));
		expect(screen.queryByTestId("field-list")).toBeNull();
	});

	it("does nothing on return without a highlighted suggestion", async () => {
		const onChange = jest.fn();
		await render(<Autocomplete value="zz" onChange={onChange} items={ITEMS} accessibilityLabel="Fruit" testID="field" />);

		await fireEvent(screen.getByTestId("field"), "submitEditing");

		expect(onChange).not.toHaveBeenCalled();
	});

	it("shows a leading glyph, takes its name from its field, and needs no test id for its list", async () => {
		await render(
			<Field label="Fruit">
				<Controlled leadingIcon={SearchIcon} />
			</Field>,
		);

		await fireEvent(screen.getByLabelText("Fruit"), "focus");
		await fireEvent.changeText(screen.getByLabelText("Fruit"), "man");

		expect(screen.getByRole("button", { name: "Mango" })).toBeOnTheScreen();
	});
});
