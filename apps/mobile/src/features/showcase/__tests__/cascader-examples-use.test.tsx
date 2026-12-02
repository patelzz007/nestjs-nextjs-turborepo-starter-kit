import { act, fireEvent, screen } from "@testing-library/react-native";
import * as React from "react";

import { fakeDeviceBoundaries, renderShowcaseExample, settle } from "../../../../test/showcase-example";
import { Cascader15Example } from "../examples/cascader/cascader-15";

/** How long the example's made-up server takes to answer. */
const LATENCY_MS = 600;

beforeEach((): void => {
	jest.useFakeTimers();
	fakeDeviceBoundaries();
});

afterEach((): void => {
	jest.useRealTimers();
});

/** Lets the made-up server answer, and the panel show what it said. */
async function answer(): Promise<void> {
	await act((): void => {
		jest.advanceTimersByTime(LATENCY_MS);
	});
	await settle();
}

describe("the cascader examples, used", () => {
	it("loads a repository's releases and a release's assets as they are opened, each with its kind", async () => {
		await renderShowcaseExample(<Cascader15Example />);
		await fireEvent.press(screen.getByRole("combobox", { name: /^Release asset/u }));
		await settle();

		await fireEvent.press(screen.getByRole("button", { name: /^acme\/web/u }));
		await answer();
		// The kind badges are decoration beside each row's name: hidden from screen readers, there on screen.
		expect(screen.getByText("stable", { includeHiddenElements: true })).toBeOnTheScreen();
		expect(screen.getByText("beta", { includeHiddenElements: true })).toBeOnTheScreen();

		await fireEvent.press(screen.getByRole("button", { name: /^v2\.1\.0/u }));
		await answer();
		await fireEvent.press(screen.getByRole("radio", { name: /^app-linux\.tar\.gz/u }));
		await settle();
		expect(screen.getByRole("combobox", { name: /app-linux\.tar\.gz/u })).toBeOnTheScreen();
	});

	it("shows the server's failure, and loads the level again on Retry", async () => {
		await renderShowcaseExample(<Cascader15Example />);
		await fireEvent.press(screen.getByRole("button", { name: "Fail the next request" }));
		expect(screen.getByRole("button", { name: "The next request will fail" })).toBeDisabled();

		await fireEvent.press(screen.getByRole("combobox", { name: /^Release asset/u }));
		await settle();
		await fireEvent.press(screen.getByRole("button", { name: /^acme\/api/u }));
		await answer();
		expect(screen.getByRole("alert")).toBeOnTheScreen();

		await fireEvent.press(screen.getByRole("button", { name: "Retry" }));
		await answer();
		expect(screen.getByRole("button", { name: /^v2\.1\.0/u })).toBeOnTheScreen();
	});
});
