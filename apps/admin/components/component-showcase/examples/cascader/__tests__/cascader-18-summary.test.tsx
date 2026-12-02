// @vitest-environment jsdom
// The shipping-zone tree (c-cascader-18): the trigger names the top of the selection and closes with the leaf
// count, in the singular for one country.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { Cascader18Example } from "@/components/component-showcase/examples/cascader/cascader-18";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

afterEach((): void => {
	cleanup();
});

/** Presses a row the way base-ui commits: a pointer press, then the click. */
function press(row: HTMLElement): void {
	act((): void => {
		fireEvent.pointerDown(row, { pointerType: "mouse" });
		fireEvent.click(row);
	});
}

describe("Cascader18Example", () => {
	installJsdomUiShims();

	it("names a lone country and counts it in the singular", () => {
		render(<Cascader18Example />, { wrapper: UiKitTestProviders });
		const trigger = screen.getByRole("combobox", { name: "Shipping destinations" });

		act((): void => {
			fireEvent.click(trigger);
		});
		press(screen.getByRole("treeitem", { name: "Germany" }));

		expect(trigger.textContent).toContain("Germany");
		expect(trigger.textContent).toContain("· 1 country");
	});

	it("folds an open zone away from the keyboard", () => {
		render(<Cascader18Example />, { wrapper: UiKitTestProviders });

		act((): void => {
			fireEvent.click(screen.getByRole("combobox", { name: "Shipping destinations" }));
		});
		expect(screen.getByRole("treeitem", { name: /^Europe/u }).getAttribute("aria-expanded")).toBe("true");
		// The tree is driven from its search field: the first ArrowDown lands on Europe, ArrowLeft folds it.
		const [search] = screen.getAllByRole("combobox").filter((element: HTMLElement): boolean => element.tagName === "INPUT");
		if (search === undefined) {
			throw new Error("the tree has a search field");
		}
		act((): void => {
			fireEvent.keyDown(search, { key: "ArrowDown" });
		});
		act((): void => {
			fireEvent.keyDown(search, { key: "ArrowLeft" });
		});

		expect(screen.getByRole("treeitem", { name: /^Europe/u }).getAttribute("aria-expanded")).toBe("false");
	});
});
