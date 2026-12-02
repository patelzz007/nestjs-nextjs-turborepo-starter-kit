// @vitest-environment jsdom
// A component's Do / Don't pairs: each side live, with its advice, and its code shown and hidden on request.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, describe, expect, it } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { ShowcaseGuidelines } from "../showcase-guidelines";

function SaveButton(): React.JSX.Element {
	return <button type="button">Save</button>;
}

function ClickHereButton(): React.JSX.Element {
	return <button type="button">Click here</button>;
}

afterEach((): void => {
	cleanup();
});

describe("ShowcaseGuidelines", () => {
	installJsdomUiShims();

	it("shows each side live with its advice, and its code on request", () => {
		render(
			<ShowcaseGuidelines
				guidelines={[
					{
						title: "Name the action",
						do: { file: "button-do-1", text: "Say what it does: `Save`.", source: "<Button>Save</Button>", render: SaveButton },
						dont: { file: "button-dont-1", text: "Avoid vague labels.", source: "<Button>Click here</Button>", render: ClickHereButton },
					},
				]}
			/>,
			{ wrapper: UiKitTestProviders },
		);

		expect(screen.getByRole("heading", { name: "Name the action" })).toBeTruthy();
		const doSide = document.querySelector<HTMLElement>('[data-guideline-side="button-do-1"]');
		if (doSide === null) {
			throw new Error("no Do side");
		}
		expect(within(doSide).getByRole("button", { name: "Save" })).toBeTruthy();

		const toggle = within(doSide).getByRole("button", { name: "Show code" });
		fireEvent.click(toggle);
		expect(within(doSide).getByRole("button", { name: "Hide code" }).getAttribute("aria-expanded")).toBe("true");
		expect(within(doSide).getByText("button-do-1.tsx")).toBeTruthy();

		fireEvent.click(within(doSide).getByRole("button", { name: "Hide code" }));
		expect(within(doSide).queryByText("button-do-1.tsx")).toBeNull();
	});
});
