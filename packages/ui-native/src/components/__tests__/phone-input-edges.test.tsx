import { fireEvent, render, screen, within } from "@testing-library/react-native";
import * as React from "react";

import { Field } from "../field";
import { formatPhoneText, PhoneInput } from "../phone-input";

function landName(country: string): string {
	return `Land ${country}`;
}

describe("PhoneInput at its edges", () => {
	it("shows a number it cannot read as typed", () => {
		expect(formatPhoneText("12", "US")).toBe("12");
	});

	it("switches to the country a typed number names, and shows the number as kept once the field is left", async () => {
		const onChange = jest.fn();
		const onBlur = jest.fn();
		await render(<PhoneInput value="" onChange={onChange} onBlur={onBlur} defaultCountry="FR" accessibilityLabel="Phone" testID="phone" />);

		await fireEvent.changeText(screen.getByTestId("phone"), "+60 12 345 6789");
		expect(screen.getByRole("button", { name: "Country: Malaysia" })).toBeOnTheScreen();
		await fireEvent(screen.getByTestId("phone"), "blur");

		expect(onChange).toHaveBeenLastCalledWith("+60123456789");
		expect(onBlur).toHaveBeenCalledTimes(1);
	});

	it("keeps an empty number empty when a country is picked, and closes the sheet without one", async () => {
		const onChange = jest.fn();
		await render(<PhoneInput value="" onChange={onChange} defaultCountry="FR" accessibilityLabel="Phone" testID="phone" />);

		await fireEvent.press(screen.getByRole("button", { name: "Country: France" }));
		const sheet = screen.getByTestId("phone-countries");
		await fireEvent.changeText(within(sheet).getByPlaceholderText("Search countries"), "belgium");
		await fireEvent.press(within(sheet).getByText("🇧🇪  Belgium"));
		expect(onChange).toHaveBeenLastCalledWith("");

		await fireEvent.press(screen.getByRole("button", { name: "Country: Belgium" }));
		await fireEvent.press(screen.getByRole("button", { name: "Close", includeHiddenElements: true }));
		expect(screen.getByRole("button", { name: "Country: Belgium" })).toHaveProp("accessibilityState", expect.objectContaining({ expanded: false }));
	});

	it("names countries in the caller's words, takes its name from its field, and needs no test id", async () => {
		await render(
			<Field label="Mobile">
				<PhoneInput value="+33612345678" onChange={jest.fn()} countryName={landName} />
			</Field>,
		);

		expect(screen.getByRole("button", { name: "Country: Land FR" })).toBeOnTheScreen();
		expect(screen.getByLabelText("Mobile")).toBeOnTheScreen();
	});
});
