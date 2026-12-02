// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { BreadcrumbStatus } from "@workspace/ui/components/breadcrumb-context";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { Gift, Wallet } from "lucide-react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BreadcrumbTrail } from "@/components/breadcrumb-trail";
import { ROUTES } from "@/lib/routes";

const trail = vi.hoisted((): { status: BreadcrumbStatus } => ({ status: { kind: "loading" } }));

vi.mock("@/components/breadcrumb-provider", () => ({ useWebBreadcrumb: (): { readonly status: BreadcrumbStatus } => ({ status: trail.status }) }));

function renderTrail(status: BreadcrumbStatus): void {
	trail.status = status;
	render(<BreadcrumbTrail />, { wrapper: UiKitTestProviders });
}

afterEach((): void => {
	cleanup();
});

describe("BreadcrumbTrail", () => {
	it("links each step through the app's router, and names the page on screen without a link", () => {
		renderTrail({
			kind: "ready",
			items: [
				{ label: "Rewards", href: ROUTES.dashboard.browse, icon: Gift },
				{ label: "My wallet", href: ROUTES.dashboard.wallet, icon: Wallet },
			],
		});

		expect(screen.getByRole("link", { name: /Rewards/u }).getAttribute("href")).toBe(ROUTES.dashboard.browse);
		expect(screen.getByText("My wallet")).toBeTruthy();
	});

	it("shows no steps while the trail is still being worked out", () => {
		renderTrail({ kind: "loading" });

		expect(screen.queryByRole("link")).toBeNull();
	});

	it("says why the trail could not be built", () => {
		renderTrail({ kind: "error", message: "This page has no place in the menu" });

		expect(screen.getByText("This page has no place in the menu")).toBeTruthy();
		expect(screen.queryByRole("link")).toBeNull();
	});
});
