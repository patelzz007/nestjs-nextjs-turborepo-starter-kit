// @vitest-environment jsdom
// The admin tables' search box: the kit pack's words when the table gives none, the table's own when it does, and
// every keystroke handed to the table.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DataTableSearchToolbar } from "../data-table-search-toolbar";

afterEach((): void => {
	cleanup();
});

describe("DataTableSearchToolbar", () => {
	it("uses the kit pack's placeholder and name when the table gives none, and hands back what is typed", () => {
		const onChange = vi.fn<(value: string) => void>();
		render(<DataTableSearchToolbar value="" onChange={onChange} />, { wrapper: UiKitTestProviders });

		const box = screen.getByRole("textbox", { name: "Search rows" });
		expect(box.getAttribute("placeholder")).toBe("Search...");
		fireEvent.change(box, { target: { value: "jane" } });
		expect(onChange).toHaveBeenCalledWith("jane");
	});

	it("uses the table's own placeholder and name", () => {
		render(<DataTableSearchToolbar value="" onChange={vi.fn()} placeholder="Search users..." ariaLabel="Search users" />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("textbox", { name: "Search users" }).getAttribute("placeholder")).toBe("Search users...");
	});
});
