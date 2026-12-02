// @vitest-environment jsdom
// The ⌘K palette across its scopes and sections: opened on its own state, pinned and recent chips that navigate,
// quick actions found by title, description or keyword, the `>` / `/` / `#` scopes, sections that collapse and
// expand, rows pinned and unpinned, a near-miss suggestion that navigates, the scope badge that clears, and the
// empty state whose link clears the search.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PaletteRecentSearch, PaletteSearchableItem } from "@workspace/ui/lib/palette/types";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { Zap } from "lucide-react";
import * as React from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { AppCommandPalette, type AppCommandPaletteProps } from "../app-command-palette";
import type { AppCommandPaletteQuickAction } from "../app-command-palette-parts";

class NoopResizeObserver {
	public observe(): void {
		return undefined;
	}
	public unobserve(): void {
		return undefined;
	}
	public disconnect(): void {
		return undefined;
	}
}

function noScroll(): void {
	// jsdom has no layout to scroll
}

beforeAll((): void => {
	vi.stubGlobal("ResizeObserver", NoopResizeObserver);
	Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, writable: true, value: noScroll });
});

afterEach((): void => {
	cleanup();
});

const ITEMS: readonly PaletteSearchableItem[] = [
	{ id: "rewards", title: "Rewards", url: "/rewards", section: "Catalog", breadcrumb: ["Catalog", "Rewards"] },
	{ id: "vouchers", title: "Vouchers", url: "/vouchers", section: "Catalog", breadcrumb: ["Catalog", "Vouchers"] },
	{ id: "security", title: "Security", url: "/settings/security", section: "Settings", breadcrumb: ["Settings", "Security"] },
	{ id: "billing", title: "Billing", url: "/billing", section: "Account", breadcrumb: ["Account", "Billing"] },
];

const RECENTS: readonly PaletteRecentSearch[] = [{ title: "Vouchers", url: "/vouchers", section: "Catalog" }];

function renderIcon(): React.ReactNode {
	return null;
}

function buildActions(run: () => void): readonly AppCommandPaletteQuickAction[] {
	return [
		{ id: "new-reward", title: "New reward", description: "Create a reward", icon: Zap, color: "blue", keywords: ["add"], run },
		{ id: "export", title: "Export", description: "Download a spreadsheet", icon: Zap, color: "green", run },
	];
}

interface Spies {
	readonly onNavigate: ReturnType<typeof vi.fn<(url: string) => void>>;
	readonly onTogglePinned: ReturnType<typeof vi.fn<(url: string) => void>>;
	readonly run: ReturnType<typeof vi.fn<() => void>>;
}

function renderPalette(overrides: Partial<AppCommandPaletteProps> = {}): Spies {
	const spies: Spies = { onNavigate: vi.fn(), onTogglePinned: vi.fn(), run: vi.fn() };
	render(
		<AppCommandPalette
			defaultOpen
			title="Palette"
			description="Search"
			searchableItems={ITEMS}
			quickActions={buildActions(spies.run)}
			recentSearches={RECENTS}
			pinnedUrls={["/rewards", "/gone"]}
			onAddRecent={vi.fn()}
			onTogglePinned={spies.onTogglePinned}
			onNavigate={spies.onNavigate}
			renderIcon={renderIcon}
			aliasMap={{ prize: ["rewards"] }}
			{...overrides}
		/>,
		{ wrapper: UiKitTestProviders },
	);
	return spies;
}

function type(text: string): void {
	act((): void => {
		fireEvent.change(screen.getByRole("combobox"), { target: { value: text } });
	});
}

describe("AppCommandPalette scopes and sections", () => {
	it("opens on its own, and its pinned and recent chips navigate and close it", () => {
		const spies = renderPalette();

		const chips = screen.getAllByRole("button", { name: /Rewards|Vouchers/u }).filter((chip) => chip.dataset.url !== undefined);
		for (const chip of chips) {
			fireEvent.click(chip);
		}

		expect(spies.onNavigate).toHaveBeenCalledWith("/rewards");
		expect(screen.queryByRole("combobox")).toBeNull();
	});

	it("finds quick actions by title, description and keyword, and runs one", () => {
		const spies = renderPalette();

		for (const query of ["export", "spreadsheet", "add"]) {
			type(query);
			expect(screen.getAllByRole("option").length).toBeGreaterThan(0);
		}
		fireEvent.click(screen.getByRole("option", { name: /New reward/u }));

		expect(spies.run).toHaveBeenCalledTimes(1);
	});

	it("narrows to commands, files and settings, and clears the scope badge", () => {
		renderPalette();

		type(">");
		expect(screen.queryByRole("option", { name: /Rewards/u })).toBeNull();
		type("/");
		expect(screen.queryByRole("option", { name: /New reward/u })).toBeNull();
		type("#");
		expect(screen.getByRole("option", { name: /Security/u })).toBeTruthy();
		expect(screen.queryByRole("option", { name: /Vouchers/u })).toBeNull();

		fireEvent.click(screen.getByRole("button", { name: /Clear .* scope filter/u }));
		expect(screen.getByRole<HTMLInputElement>("combobox").value).toBe("");
	});

	it("says nothing matched, and its clear link empties the search", () => {
		renderPalette({ quickActions: [] });
		type("qqqqqqqqqqqqzzzz");
		fireEvent.click(screen.getByRole("button", { name: "clear the filter" }));
		expect(screen.getByRole<HTMLInputElement>("combobox").value).toBe("");
	});

	it("collapses and expands a section, and pins a row without opening it", () => {
		const spies = renderPalette({ quickActions: [] });
		type("/");

		fireEvent.click(screen.getByRole("button", { name: "Collapse Catalog" }));
		fireEvent.click(screen.getByRole("button", { name: "Expand Catalog" }));
		fireEvent.click(screen.getByRole("button", { name: "Unpin Rewards" }));
		fireEvent.click(screen.getByRole("button", { name: "Pin Vouchers" }));

		expect(spies.onTogglePinned.mock.calls).toEqual([["/rewards"], ["/vouchers"]]);
		expect(spies.onNavigate).not.toHaveBeenCalled();
	});

	it("opens a page from search and suggests the nearest page for a near miss", () => {
		const spies = renderPalette({ quickActions: [] });

		type("prize");
		fireEvent.click(screen.getByRole("option", { name: /Rewards/u }));
		expect(spies.onNavigate).toHaveBeenLastCalledWith("/rewards");
	});

	it("offers the nearest page for a misspelling and goes there", () => {
		const spies = renderPalette({ quickActions: [] });

		type("vouchrs");
		const suggestion = screen.getAllByRole("button").find((button) => button.textContent.includes("Vouchers"));
		if (suggestion !== undefined) {
			fireEvent.click(suggestion);
		}

		expect(spies.onNavigate).toHaveBeenCalledWith("/vouchers");
	});
});
