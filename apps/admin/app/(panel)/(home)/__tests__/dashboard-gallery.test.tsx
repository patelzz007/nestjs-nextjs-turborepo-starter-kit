// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import type * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import DashboardGallery from "../dashboard-gallery";

/** A cold chunk is Vite transforming its module tree on demand, far slower than `waitFor`'s 1 s default. */
const CHUNK_LOAD_TIMEOUT_MS = 30_000;

/** The overview's live data is the cards' own concern; here they only mark their place. */
vi.mock("@/components/dashboard/platform-sales-cards", () => ({
	PlatformSalesCards: (): React.JSX.Element => <section aria-label="Platform sales" />,
}));

beforeEach(() => {
	// The gallery's sections mount only when scrolled near; jsdom has no layout, so nothing intersects.
	vi.stubGlobal(
		"IntersectionObserver",
		vi.fn(function OffscreenObserver() {
			return { observe: vi.fn(), disconnect: vi.fn() };
		}),
	);
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

describe("the admin landing page", () => {
	it("shows the overview, then the component gallery's samples where the gallery is served", () => {
		render(<DashboardGallery showShowcase />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("region", { name: "Platform sales" })).toBeDefined();
		expect(screen.getByRole("navigation", { name: "Jump to component demos" })).toBeDefined();
		expect(screen.getByRole("heading", { name: "Component gallery" })).toBeDefined();
	});

	it(
		"loads each sample as it scrolls into view, and jumps to one from the index",
		async () => {
			vi.stubGlobal(
				"IntersectionObserver",
				vi.fn(function OnScreenObserver(callback: (entries: readonly { readonly isIntersecting: boolean }[]) => void) {
					return {
						observe: (): void => {
							callback([{ isIntersecting: true }]);
						},
						disconnect: vi.fn(),
					};
				}),
			);
			const scrolled = vi.fn<(options?: ScrollIntoViewOptions) => void>();
			Element.prototype.scrollIntoView = scrolled;
			render(<DashboardGallery showShowcase />, { wrapper: UiKitTestProviders });

			for (const id of ["demo-breadcrumbs", "demo-table", "demo-accordion", "demo-combobox", "demo-select", "demo-alerts", "demo-toasts"]) {
				await waitFor(
					(): void => {
						expect(document.getElementById(id)?.querySelector('[data-skeleton="section"]')).toBeNull();
					},
					{ timeout: CHUNK_LOAD_TIMEOUT_MS },
				);
			}
			fireEvent.click(screen.getByRole("button", { name: "Toasts" }));
			expect(scrolled).toHaveBeenCalledWith({ behavior: "smooth", block: "start" });
		},
		CHUNK_LOAD_TIMEOUT_MS,
	);

	it("shows the overview alone in a deployment without the gallery", () => {
		render(<DashboardGallery showShowcase={false} />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("region", { name: "Platform sales" })).toBeDefined();
		expect(screen.queryByRole("navigation", { name: "Jump to component demos" })).toBeNull();
		expect(screen.queryByRole("heading", { name: "Component gallery" })).toBeNull();
	});
});
