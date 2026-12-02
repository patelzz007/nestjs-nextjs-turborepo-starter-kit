// @vitest-environment jsdom
// The comboboxes with a "No …" row: picking it clears the selection instead of joining it, and the trigger falls
// back to its prompt.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { Combobox24Example } from "../combobox-24";
import { Combobox26Example } from "../combobox-26";
import { Combobox27Example } from "../combobox-27";

afterEach((): void => {
	cleanup();
});

function openAndPick(optionName: string): HTMLElement {
	const [trigger] = screen.getAllByRole("combobox");
	if (trigger === undefined) {
		throw new Error("no combobox");
	}
	act((): void => {
		fireEvent.click(trigger);
	});
	const option = screen.getByRole("option", { name: new RegExp(optionName, "u") });
	act((): void => {
		fireEvent.pointerDown(option, { pointerType: "mouse" });
		fireEvent.click(option);
	});
	return trigger;
}

describe("comboboxes with a clearing row", () => {
	installJsdomUiShims();

	it("empties the members with No members", () => {
		render(<Combobox24Example />, { wrapper: UiKitTestProviders });
		const before = screen
			.getAllByRole("combobox")
			.map((box) => box.textContent)
			.join("|");
		const trigger = openAndPick("No members");
		expect(trigger.textContent).not.toBe(before);
		expect(screen.queryByRole("option", { name: /Noah Foster/u, selected: true })).toBeNull();
	});

	it("empties the labels with No label", () => {
		render(<Combobox26Example />, { wrapper: UiKitTestProviders });
		const trigger = openAndPick("No label");
		expect(trigger.textContent).toContain("Add label");
	});

	it("drops the team with No team", () => {
		render(<Combobox27Example />, { wrapper: UiKitTestProviders });
		const trigger = openAndPick("No team");
		expect(trigger.textContent).toContain("No team");
	});
});
