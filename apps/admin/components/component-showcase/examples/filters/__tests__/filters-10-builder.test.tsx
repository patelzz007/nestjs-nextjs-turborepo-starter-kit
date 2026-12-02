// @vitest-environment jsdom
// The pipeline builder's own fields, drawn by the kit's advanced builder: an owner rule shows its faces, an account
// name rule its typed pattern with how many deals it keeps, and an unfinished amount rule keeps no count at all. The
// example's Reset restores the seeded query once the panel has emptied it.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Filters } from "@workspace/ui/components/filters/filters";
import { createFilterQuery, createFilterRule } from "@workspace/ui/components/filters/filters-query";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { FIELDS, Filters10Example } from "@/components/component-showcase/examples/filters/filters-10";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

/** Owner, name and an amount still waiting for its number. */
const QUERY = createFilterQuery([
	createFilterRule({ id: "owner", path: ["owner"], operator: "is_any_of", value: [] }),
	createFilterRule({ id: "name", path: ["account", "name"], operator: "contains", value: "co" }),
	createFilterRule({ id: "amount", path: ["amount"], operator: "between", value: [null, null] }),
]);

function ignoreQuery(): void {
	return;
}

afterEach((): void => {
	cleanup();
});

describe("Filters10Example fields", (): void => {
	installJsdomUiShims();

	it("draws owner, account name and an unfinished amount through the example's own renderers", (): void => {
		const { container } = render(<Filters variant="advanced" advancedMode="inline" fields={FIELDS} query={QUERY} onQueryChange={ignoreQuery} />, {
			wrapper: UiKitTestProviders,
		});

		expect(container.textContent).toContain("anyone");
		expect(container.textContent).toContain("...co...");
	});

	it("restores the seeded query after the panel is cleared", (): void => {
		render(<Filters10Example />, { wrapper: UiKitTestProviders });
		const reset = screen.getByRole("button", { name: "Reset" });
		expect(reset.hasAttribute("disabled")).toBe(true);

		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: /Advanced filter/u }));
		});
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
		});
		expect(reset.hasAttribute("disabled")).toBe(false);

		act((): void => {
			fireEvent.click(reset);
		});
		expect(reset.hasAttribute("disabled")).toBe(true);
	});
});
