// @vitest-environment jsdom
// The product form's category picker: it offers the server's matches for the typed text (a capped page, never the
// whole catalog), names a pre-filled category from its own lookup, and looks nothing up while none is picked.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { CATEGORY_PICKER_RESULT_LIMIT, CategoryPicker } from "../category-picker";

/** What the category list answers for the current search. */
interface ListAnswer {
	categories: readonly { readonly id: string; readonly name: string }[] | undefined;
}

const list = vi.hoisted((): ListAnswer => ({ categories: undefined }));
const { listQuery, detailQuery } = vi.hoisted(() => ({
	listQuery: vi.fn<(input: { readonly limit: number; readonly search?: string }) => void>(),
	detailQuery: vi.fn<(input: { readonly id: string }, options: { readonly enabled: boolean }) => void>(),
}));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			sampleCategory: {
				list: {
					useQuery: (input: { readonly limit: number; readonly search?: string }): object => {
						listQuery(input);
						return { data: list.categories === undefined ? undefined : { data: list.categories }, isFetching: false, isError: false };
					},
				},
				detail: {
					useQuery: (input: { readonly id: string }, options: { readonly enabled: boolean }): object => {
						detailQuery(input, options);
						return { data: options.enabled ? { data: { id: input.id, name: "Archived drinks" } } : undefined };
					},
				},
			},
		},
	}),
}));

beforeEach((): void => {
	list.categories = undefined;
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

function field(): HTMLInputElement {
	const input = screen.getByPlaceholderText("Search categories…");
	if (!(input instanceof HTMLInputElement)) {
		throw new Error("the picker's field is an input");
	}
	return input;
}

describe("CategoryPicker", () => {
	installJsdomUiShims();

	it("asks for a capped page of matches, and looks nothing up while none is picked", () => {
		render(<CategoryPicker id="category" value="" onChange={vi.fn()} invalid={false} />, { wrapper: UiKitTestProviders });

		expect(listQuery).toHaveBeenLastCalledWith(expect.objectContaining({ limit: CATEGORY_PICKER_RESULT_LIMIT }));
		expect(detailQuery).toHaveBeenLastCalledWith({ id: "" }, { enabled: false });
		expect(field().value).toBe("");
	});

	it("names a pre-filled category from its own lookup, and offers the server's matches", () => {
		list.categories = [{ id: "c-1", name: "Beverages" }];
		render(<CategoryPicker id="category" value="c-9" onChange={vi.fn()} invalid={false} />, { wrapper: UiKitTestProviders });

		expect(field().value).toBe("Archived drinks");
		act((): void => {
			fireEvent.keyDown(field(), { key: "ArrowDown" });
		});
		expect(screen.getByRole("option", { name: "Beverages" })).toBeTruthy();
	});
});
