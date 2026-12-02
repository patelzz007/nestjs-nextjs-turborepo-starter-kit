// @vitest-environment jsdom
// The ⌘K palette at its edges. A recent search for a page the menu no longer holds goes nowhere. Pinned chips with no
// recents or quick actions below them are divided from the pages alone; recents with nothing below stay undivided. A
// page draws its own icon, a deep breadcrumb with separators, and no trail at the top level. Extra results above the
// pages are divided from them.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PaletteRecentSearch, PaletteSearchableItem } from "@workspace/ui/lib/palette/types";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { AppCommandPalette, type AppCommandPaletteProps } from "../app-command-palette";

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
	{ id: "billing", title: "Billing", url: "/billing", section: "Account", breadcrumb: ["Account", "Billing"] },
];
const STALE_RECENT: readonly PaletteRecentSearch[] = [{ title: "Old report", url: "/reports/old", section: "Reports" }];

function renderIcon(): React.ReactNode {
	return null;
}

function renderPalette(overrides: Partial<AppCommandPaletteProps>): ReturnType<typeof vi.fn<(url: string) => void>> {
	const onNavigate = vi.fn<(url: string) => void>();
	render(
		<AppCommandPalette
			defaultOpen
			title="Palette"
			description="Search"
			searchableItems={ITEMS}
			quickActions={[]}
			recentSearches={[]}
			pinnedUrls={[]}
			onAddRecent={vi.fn()}
			onTogglePinned={vi.fn()}
			onNavigate={onNavigate}
			renderIcon={renderIcon}
			{...overrides}
		/>,
		{ wrapper: UiKitTestProviders },
	);
	return onNavigate;
}

/** The palette's dividers: a one-pixel rule in its own padded row. */
function dividers(): number {
	return document.querySelectorAll("div.px-4.py-1 > div.h-px").length;
}

describe("AppCommandPalette edges", () => {
	it("goes nowhere for a recent search whose page the menu no longer holds", (): void => {
		const onNavigate = renderPalette({ recentSearches: STALE_RECENT });
		fireEvent.click(screen.getByRole("button", { name: "Old report" }));

		expect(onNavigate).not.toHaveBeenCalled();
	});

	it("divides pinned chips from the pages when nothing else sits between them", (): void => {
		renderPalette({ pinnedUrls: ["/rewards"] });

		expect(screen.getByRole("button", { name: "Rewards" })).toBeTruthy();
		expect(dividers()).toBeGreaterThan(0);
	});

	it("leaves recents undivided when no pages or actions follow them", (): void => {
		renderPalette({ searchableItems: [], recentSearches: STALE_RECENT });

		expect(screen.getByRole("button", { name: "Old report" })).toBeTruthy();
		expect(dividers()).toBe(0);
	});

	it("draws a page's own icon, a deep breadcrumb with its separators, and no trail for a top-level page", (): void => {
		function iconFor(iconName: string | undefined): React.ReactNode {
			return <span data-icon={iconName ?? "none"} />;
		}
		const deep: PaletteSearchableItem = { id: "tax", title: "Tax", url: "/settings/billing/tax", section: "Settings", breadcrumb: ["Settings", "Billing", "Tax"] };
		const top: PaletteSearchableItem = { id: "home", title: "Home", url: "/", section: "General", breadcrumb: ["Home"] };
		renderPalette({ searchableItems: [deep, top], renderIcon: iconFor });

		expect(document.querySelectorAll("[data-icon]").length).toBeGreaterThan(0);
		expect(document.querySelectorAll(".lucide-chevron-right").length).toBe(1);
		expect(screen.getByText("Home").closest("[cmdk-item], [role=option]")?.textContent).not.toContain("›");
	});

	it("divides extra results from the pages below them", (): void => {
		renderPalette({ extraResults: <p>From the help centre</p>, hasExtraResults: true });

		expect(screen.getByText("From the help centre")).toBeTruthy();
		expect(dividers()).toBeGreaterThan(0);
	});
});
