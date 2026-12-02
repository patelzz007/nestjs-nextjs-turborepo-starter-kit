import { fireEvent, screen } from "@testing-library/react-native";
import * as React from "react";

import { fakeDeviceBoundaries, renderShowcaseExample } from "../../../../test/showcase-example";
import { Pagination14Example } from "../examples/pagination/pagination-14";
import { Pagination5Example } from "../examples/pagination/pagination-5";

beforeEach((): void => {
	fakeDeviceBoundaries();
});

/** Types `text` into the page box and presses Go. */
async function goTo(text: string): Promise<void> {
	await fireEvent.changeText(screen.getByLabelText("Go to page"), text);
	await fireEvent.press(screen.getByRole("button", { name: "Go" }));
}

describe("the pagination examples' page box, used", () => {
	it.each([
		{ name: "Pagination5Example", example: <Pagination5Example /> },
		{ name: "Pagination14Example", example: <Pagination14Example /> },
	])("$name goes to a page that exists, and keeps what was typed for one that does not", async ({ example }: { readonly example: React.JSX.Element }) => {
		await renderShowcaseExample(example);

		for (const wrong of ["two", "2.5", "0", "99"]) {
			await goTo(wrong);
			expect(screen.getByLabelText("Go to page")).toHaveDisplayValue(wrong);
		}

		await goTo("3");
		expect(screen.getByLabelText("Go to page")).toHaveDisplayValue("");
		expect(screen.getByRole("button", { name: /3/u, selected: true })).toBeOnTheScreen();
	});
});
