import { render, screen } from "@testing-library/react-native";
import BoldIcon from "lucide-react-native/icons/bold";
import * as React from "react";

import { Avatar } from "../avatar";
import { ToggleGroup } from "../toggle-group";

describe("ToggleGroup chips", () => {
	it("draws one attached chip on its own, and a middle chip squared on both sides", async () => {
		const view = await render(<ToggleGroup type="single" label="Size" options={[{ value: "one", label: "One" }]} value="one" onChange={jest.fn()} spacing="attached" />);
		expect(screen.getByRole("radio", { name: "One" })).toBeOnTheScreen();

		await view.rerender(
			<ToggleGroup
				type="single"
				label="Size"
				options={[
					{ value: "s", label: "S" },
					{ value: "m", label: "M" },
					{ value: "l", label: "L" },
				]}
				value="m"
				onChange={jest.fn()}
				spacing="attached"
			/>,
		);
		expect(screen.getByRole("radio", { name: "M" })).toHaveProp("className", expect.stringContaining("rounded-none"));
	});

	it("hides a chip's label only when it has an icon, and shows a spinner on the pressed chip while loading", async () => {
		await render(
			<ToggleGroup
				type="multiple"
				label="Format"
				options={[
					{ value: "bold", label: "Bold", icon: BoldIcon },
					{ value: "plain", label: "Plain" },
				]}
				value={["bold"]}
				onChange={jest.fn()}
				hideLabels
				loading
			/>,
		);

		expect(screen.queryByText("Bold")).toBeNull();
		expect(screen.getByText("Plain")).toBeOnTheScreen();
		expect(screen.getByRole("checkbox", { name: "Bold" })).toBeBusy();
	});
});

describe("Avatar extras", () => {
	it("draws initials with a ring, and initials alone named by the caller", async () => {
		const view = await render(<Avatar name="Ada Lovelace" imageUrl={null} ring="success" testID="avatar" />);
		expect(screen.getByLabelText("Ada Lovelace's initials")).toBeOnTheScreen();
		expect(screen.getByTestId("avatar")).toBeOnTheScreen();

		await view.rerender(<Avatar name="Ada Lovelace" imageUrl={null} loading accessibilityLabel="Ada" />);
		expect(screen.getByLabelText("Ada")).toBeOnTheScreen();
	});
});
