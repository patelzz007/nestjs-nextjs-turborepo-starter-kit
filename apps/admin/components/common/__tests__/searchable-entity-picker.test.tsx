// @vitest-environment jsdom
// The server-searched entity picker: it shows a pre-filled value under the label it was given, picks an option,
// clears back to none, and in an empty list says why (nothing matched, or the search failed).
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { entityLabelOf, SearchableEntityPicker, toSearchParam, type EntityOption, type SearchableEntityPickerProps } from "../searchable-entity-picker";

const OPTIONS: readonly EntityOption[] = [
	{ id: "m-1", label: "Sunrise Café" },
	{ id: "m-2", label: "Moonlight Bakery" },
];

afterEach((): void => {
	cleanup();
});

function renderPicker(overrides: Partial<SearchableEntityPickerProps> = {}): ReturnType<typeof vi.fn<(id: string) => void>> {
	const onChange = vi.fn<(id: string) => void>();
	render(
		<SearchableEntityPicker
			id="merchant"
			value=""
			onChange={onChange}
			options={OPTIONS}
			selectedLabel={undefined}
			onSearch={vi.fn()}
			isLoading={false}
			isError={false}
			placeholder="Find a merchant"
			emptyText="No merchant matches"
			errorText="Could not search merchants"
			{...overrides}
		/>,
		{ wrapper: UiKitTestProviders },
	);
	return onChange;
}

function input(): HTMLInputElement {
	const field = screen.getByPlaceholderText("Find a merchant");
	if (!(field instanceof HTMLInputElement)) {
		throw new Error("the picker's field is an input");
	}
	return field;
}

describe("SearchableEntityPicker", () => {
	installJsdomUiShims();

	it("shows a pre-filled value that is not among the matches under its given label, or blank without one", () => {
		renderPicker({ value: "m-9", options: [], selectedLabel: "Old Town Deli" });
		expect(input().value).toBe("Old Town Deli");
		cleanup();

		renderPicker({ value: "m-9", options: [], selectedLabel: undefined });
		expect(input().value).toBe("");
	});

	it("picks an option, and clears back to none", () => {
		const onChange = renderPicker({ value: "m-1" });
		expect(input().value).toBe("Sunrise Café");

		act((): void => {
			fireEvent.keyDown(input(), { key: "ArrowDown" });
		});
		act((): void => {
			fireEvent.click(screen.getByRole("option", { name: "Moonlight Bakery" }));
		});
		expect(onChange).toHaveBeenLastCalledWith("m-2");

		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: /clear/iu }));
		});
		expect(onChange).toHaveBeenLastCalledWith("");
	});

	it("says nothing matched, or that the search failed", () => {
		renderPicker({ options: [] });
		act((): void => {
			fireEvent.keyDown(input(), { key: "ArrowDown" });
		});
		expect(screen.getByRole("status").textContent).toContain("No merchant matches");
		cleanup();

		renderPicker({ options: [], isError: true });
		act((): void => {
			fireEvent.keyDown(input(), { key: "ArrowDown" });
		});
		expect(screen.getByRole("status").textContent).toContain("Could not search merchants");
	});

	it("names a match, the selected id by its given label, and any other id as blank", () => {
		const source = { options: OPTIONS, value: "m-9", selectedLabel: "Old Town Deli" };

		expect(entityLabelOf(source, "m-2")).toBe("Moonlight Bakery");
		expect(entityLabelOf(source, "m-9")).toBe("Old Town Deli");
		expect(entityLabelOf(source, "m-7")).toBe("");
	});

	it("searches by the trimmed text, and not at all for a blank box", () => {
		expect(toSearchParam("  bakery ")).toBe("bakery");
		expect(toSearchParam("   ")).toBeUndefined();
	});
});
