import { fireEvent, screen } from "@testing-library/react-native";
import * as React from "react";

import { fakeDeviceBoundaries, measureSliders, renderShowcaseExample, settle } from "../../../../test/showcase-example";
import { Filters12Example } from "../examples/filters/filters-12";
import { Filters5Example } from "../examples/filters/filters-5";
import { Filters6Example } from "../examples/filters/filters-6";
import { Filters9Example } from "../examples/filters/filters-9";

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

describe("the filter bar's custom editors, used", () => {
	it("sets a day by phrase, today or tomorrow, and a span of days from a preset", async () => {
		await renderShowcaseExample(<Filters5Example />);

		await addFilter("Due date");
		await fireEvent.press(screen.getByRole("button", { name: /^tomorrow$/iu }));
		await fireEvent.press(screen.getByRole("button", { name: /^today$/iu }));
		await apply();
		expect(screen.getByRole("button", { name: /^Due date is on today/iu })).toBeOnTheScreen();

		await addFilter("Created");
		await fireEvent.press(screen.getByRole("button", { name: "Last 30 days" }));
		await fireEvent.press(screen.getByRole("button", { name: "Last 7 days" }));
		await apply();
		expect(screen.getByRole("button", { name: /^Created is between/iu })).toBeOnTheScreen();
	});

	it("drags a span of scores and a ceiling on spend", async () => {
		await renderShowcaseExample(<Filters6Example />);

		await addFilter("Health score");
		await measureSliders();
		await fireEvent(screen.getByRole("adjustable", { name: "Health score from" }), "accessibilityAction", { nativeEvent: { actionName: "increment" } });
		await apply();
		expect(screen.getByRole("button", { name: /^Health score is between 1/u })).toBeOnTheScreen();

		await addFilter("Monthly spend");
		await measureSliders();
		await fireEvent(screen.getByRole("adjustable", { name: "Monthly spend" }), "accessibilityAction", { nativeEvent: { actionName: "decrement" } });
		await apply();
		expect(screen.getByRole("button", { name: /^Monthly spend is at most 4,?950/u })).toBeOnTheScreen();
	});

	it("takes one keyword a line, and nothing for blank lines", async () => {
		await renderShowcaseExample(<Filters9Example />);

		await addFilter("Keywords");
		await fireEvent.changeText(screen.getByLabelText("Keywords"), "  \n ");
		await fireEvent.changeText(screen.getByLabelText("Keywords"), " refund \nlate");
		await apply();

		expect(screen.getByRole("button", { name: /^Keywords is any of refund, late/u })).toBeOnTheScreen();
	});

	it("logs a change that touches no one rule, like clearing them all", async () => {
		await renderShowcaseExample(<Filters12Example />);

		await fireEvent.press(screen.getByRole("button", { name: /^Clear/u }));
		await settle();

		expect(screen.getByText("clear")).toBeOnTheScreen();
	});
});
