// @vitest-environment jsdom
// The field picker's quieter paths. A field draws its icon and a field with a null icon draws none; the caller's
// labels override the bar's; a search hit at the root names no parent; and the breadcrumb's Back button climbs a level.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { stubFiltersDom } from "@workspace/ui/testing/filters-test-utils";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { Filters } from "../filters";
import { FilterFieldPicker } from "../filters-builder";
import { createFilterQuery } from "../filters-query";
import type { FilterField, FilterLabels } from "../filters-types";

const EMPTY = createFilterQuery();

const FIELDS: readonly FilterField[] = [
	{ id: "status", label: "Status", type: "text", icon: <span data-testid="status-icon" /> },
	{ id: "plain", label: "Plain", type: "text", icon: null },
	{ id: "owner", label: "Owner", fields: [{ id: "email", label: "Email", type: "text" }] },
];

const OWN_LABELS: Partial<FilterLabels> = { searchFields: "Find a column" };

function noop(): void {
	return;
}

function Picker(): React.JSX.Element {
	const [path, setPath] = React.useState<readonly string[]>([]);
	const [query, setQuery] = React.useState("");
	return (
		<UiKitTestProviders>
			<Filters fields={FIELDS} query={EMPTY} onQueryChange={noop}>
				<FilterFieldPicker path={path} onPathChange={setPath} query={query} onQueryChange={setQuery} onSelect={noop} labels={OWN_LABELS} />
			</Filters>
		</UiKitTestProviders>
	);
}

beforeEach((): void => {
	stubFiltersDom();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

describe("FilterFieldPicker edges", () => {
	it("draws a field's icon, none for a null icon, and the caller's labels", (): void => {
		render(<Picker />);

		expect(screen.getByTestId("status-icon")).toBeDefined();
		expect(screen.getByRole("option", { name: "Plain" }).querySelector(".text-muted-foreground")).toBeNull();
		expect(screen.getByRole("combobox", { name: "Find a column" })).toBeDefined();
	});

	it("names no parent for a root-level search hit", (): void => {
		render(<Picker />);
		act((): void => {
			fireEvent.change(screen.getByRole("combobox", { name: "Find a column" }), { target: { value: "plai" } });
		});

		expect(screen.getByRole("option", { name: "Plain" }).textContent).toBe("Plain");
	});

	it("climbs a level from the breadcrumb's Back button", (): void => {
		render(<Picker />);
		act((): void => {
			fireEvent.click(screen.getByRole("option", { name: /^Owner/u }));
		});
		expect(screen.getByRole("option", { name: "Email" })).toBeDefined();

		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: /Back/u }));
		});

		expect(screen.getByRole("option", { name: /^Owner/u })).toBeDefined();
	});

	it("stays at its level for a key other than Backspace in the search", (): void => {
		render(<Picker />);
		act((): void => {
			fireEvent.click(screen.getByRole("option", { name: /^Owner/u }));
		});

		act((): void => {
			fireEvent.keyDown(screen.getByRole("combobox", { name: "Find a column" }), { key: "Delete" });
		});

		expect(screen.getByRole("option", { name: "Email" })).toBeDefined();
	});
});

describe("FiltersBuilder", () => {
	it("closes its draft when the picker is dismissed", (): void => {
		render(
			<UiKitTestProviders>
				<Filters fields={FIELDS} query={EMPTY} onQueryChange={noop} />
			</UiKitTestProviders>,
		);
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: /Add filter/u }));
		});
		const search = screen.getByRole("combobox");

		act((): void => {
			fireEvent.keyDown(search, { key: "Escape" });
		});

		expect(screen.queryByRole("combobox")).toBeNull();
	});
});
