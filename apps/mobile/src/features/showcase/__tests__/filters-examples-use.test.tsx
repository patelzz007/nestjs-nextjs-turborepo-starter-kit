import { fireEvent, screen } from "@testing-library/react-native";
import * as React from "react";

import { fakeDeviceBoundaries, renderShowcaseExample, settle } from "../../../../test/showcase-example";
import { Filters8Example } from "../examples/filters/filters-8";

beforeEach((): void => {
	jest.useFakeTimers();
	fakeDeviceBoundaries();
});

afterEach((): void => {
	jest.useRealTimers();
});

/** Opens "Add filter" and picks the field named `field`. */
async function addFilter(field: string): Promise<void> {
	await fireEvent.press(screen.getByRole("button", { name: "Add filter" }));
	await settle();
	await fireEvent.press(screen.getByRole("button", { name: field }));
	await settle();
}

async function apply(): Promise<void> {
	await fireEvent.press(screen.getByRole("button", { name: "Apply" }));
	await settle();
}

describe("the filter bar's own editors, used", () => {
	it("picks a priority from segments, a channel from radios, tags from chips and a flag from a switch", async () => {
		await renderShowcaseExample(<Filters8Example />);

		await addFilter("Priority");
		await fireEvent.press(screen.getByRole("radio", { name: "Urgent" }));
		await apply();
		expect(screen.getByRole("button", { name: /^Priority is Urgent/u })).toBeOnTheScreen();

		await addFilter("Channel");
		await fireEvent.press(screen.getByRole("radio", { name: /^Chat/u }));
		await apply();
		expect(screen.getByRole("button", { name: /^Channel is Chat/u })).toBeOnTheScreen();

		await addFilter("Tags");
		await fireEvent.press(screen.getByRole("checkbox", { name: "Bug" }));
		await fireEvent.press(screen.getByRole("checkbox", { name: "Docs" }));
		await apply();
		expect(screen.getByRole("button", { name: /^Tags has any of Bug, Docs/u })).toBeOnTheScreen();

		await addFilter("VIP customer");
		await fireEvent.press(screen.getByRole("switch", { name: "VIP customer" }));
		await apply();
		expect(screen.getByRole("button", { name: /^VIP customer is/u })).toBeOnTheScreen();
	});
});
