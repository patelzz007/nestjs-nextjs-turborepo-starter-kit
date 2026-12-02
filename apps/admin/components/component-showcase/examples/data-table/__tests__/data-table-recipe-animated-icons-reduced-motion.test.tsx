// @vitest-environment jsdom
// The animated-icons recipe for a reader who asks for reduced motion. Its own file: Motion reads the preference once,
// the first time any icon asks, so every render in this file sees the reduced-motion answer.
import { cleanup, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DataTableRecipeAnimatedIcons } from "@/components/component-showcase/examples/data-table/data-table-recipe-animated-icons";
import { installJsdomUiShims, installReducedMotion } from "@/testing/jsdom-ui-shims";

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
});

describe("animated icons recipe with reduced motion", () => {
	installJsdomUiShims();
	// Reduced motion alone: every-query-matches would also switch the table to its phone cards, which hide the
	// inline actions whose icons are under test.
	installReducedMotion();

	it("keeps every icon still: no motion is bound to its control", () => {
		// `addEventListener` lives on EventTarget: a spy on HTMLElement's prototype would see nothing.
		const listen = vi.spyOn(EventTarget.prototype, "addEventListener");
		render(<DataTableRecipeAnimatedIcons />, { wrapper: UiKitTestProviders });

		// Each row's inline Sync button carries an animated icon.
		expect(screen.getAllByRole("button", { name: /Sync/u }).length).toBeGreaterThan(0);
		expect(listen.mock.calls.some(([type]) => type === "pointerenter")).toBe(false);
	});
});
