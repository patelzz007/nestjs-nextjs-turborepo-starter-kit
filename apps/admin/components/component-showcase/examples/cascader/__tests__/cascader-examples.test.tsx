// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { describe, expect, it } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";
import { Cascader13Example } from "@/components/component-showcase/examples/cascader/cascader-13";
import { Cascader4Example } from "@/components/component-showcase/examples/cascader/cascader-4";
import { Cascader9Example } from "@/components/component-showcase/examples/cascader/cascader-9";

/** Presses a row the way base-ui commits: a pointer press, then the click. */
function pressRow(name: RegExp): void {
	const row = screen.getByRole("option", { name });
	act((): void => {
		fireEvent.pointerDown(row, { pointerType: "mouse" });
		fireEvent.click(row);
	});
}

describe("Cascader gallery example interactions", (): void => {
	installJsdomUiShims();

	it("drills down to a leaf and reports the committed path", async (): Promise<void> => {
		render(<Cascader9Example />, { wrapper: UiKitTestProviders });

		act((): void => {
			fireEvent.click(screen.getByRole("combobox", { name: "Menu item" }));
		});

		pressRow(/^Food/);
		expect(await screen.findByRole("option", { name: /^Mains/ })).toBeTruthy();
		pressRow(/^Mains/);
		expect(await screen.findByRole("option", { name: /^Curry/ })).toBeTruthy();
		pressRow(/^Curry/);

		expect(await screen.findByText("select: Food / Mains / Curry")).toBeTruthy();
		expect(screen.getByRole("combobox", { name: "Menu item" }).textContent).toContain("Curry");
	});

	it("features a picked item with its kind, its collection and its length", async (): Promise<void> => {
		render(<Cascader13Example />, { wrapper: UiKitTestProviders });
		const trigger = screen.getByRole("combobox", { name: "Featured media" });
		expect(trigger.textContent).toContain("Select an item to feature");

		act((): void => {
			fireEvent.click(trigger);
		});
		pressRow(/^Getting started/u);
		await screen.findByRole("option", { name: /^Install and setup/u });
		pressRow(/^Install and setup/u);
		await screen.findByRole("option", { name: /Install the CLI/u });
		pressRow(/Install the CLI/u);

		expect(trigger.textContent).toContain("Install the CLI");
		expect(trigger.textContent).toContain("Install and setup");
		expect(trigger.textContent).toContain("6:12");
	});

	it("runs an import from the footer's submenu and closes it", async (): Promise<void> => {
		render(<Cascader4Example />, { wrapper: UiKitTestProviders });

		act((): void => {
			fireEvent.click(screen.getByRole("combobox", { name: "Property" }));
		});
		act((): void => {
			fireEvent.click(screen.getByText("Import properties from"));
		});
		const slack = await screen.findByText("Slack");
		act((): void => {
			fireEvent.click(slack);
		});

		expect(await screen.findByText("Importing from Slack")).toBeTruthy();
	});
});
