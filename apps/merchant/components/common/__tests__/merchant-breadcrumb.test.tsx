// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { UiKitLabelsProvider } from "@workspace/ui/components/ui-kit-labels-provider";
import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MerchantBreadcrumbProvider, useMerchantBreadcrumb } from "@/components/common/merchant-breadcrumb";

const route = vi.hoisted((): { pathname: string; tenantSlug: string | undefined } => ({ pathname: "/t/acme-coffee/rewards", tenantSlug: "acme-coffee" }));

vi.mock("next/navigation", () => ({ usePathname: (): string => route.pathname }));
vi.mock("@/contexts/tenancy/lib/tenant/use-tenant-slug", () => ({ useTenantSlug: (): string | undefined => route.tenantSlug }));

/** The trail as the page shows it: its labels and links, or its status while it is not ready. */
function TrailProbe(): React.JSX.Element {
	const { status } = useMerchantBreadcrumb();
	return <p data-testid="trail">{status.kind === "ready" ? status.items.map((item) => `${item.label}=${item.href ?? ""}`).join(" › ") : status.kind}</p>;
}

function renderTrail(): string {
	render(
		<MerchantBreadcrumbProvider>
			<TrailProbe />
		</MerchantBreadcrumbProvider>,
		{ wrapper: UiKitTestProviders },
	);
	return screen.getByTestId("trail").textContent;
}

afterEach((): void => {
	cleanup();
	route.pathname = "/t/acme-coffee/rewards";
	route.tenantSlug = "acme-coffee";
});

describe("MerchantBreadcrumbProvider", () => {
	it("names the page on screen from the sidebar's own words, linking through the store's path", () => {
		const trail = renderTrail();

		expect(trail).toContain("Rewards");
		expect(trail).toContain("/t/acme-coffee/rewards");
	});

	it("words the trail in English when no language is chosen on screen", () => {
		render(
			<UiKitLabelsProvider labels={UI_KIT_LABELS_EN}>
				<MerchantBreadcrumbProvider>
					<TrailProbe />
				</MerchantBreadcrumbProvider>
			</UiKitLabelsProvider>,
		);

		expect(screen.getByTestId("trail").textContent).toContain("Rewards");
	});

	it("follows the page as the member moves around", () => {
		route.pathname = "/t/acme-coffee/dashboard";

		expect(renderTrail()).toContain("Dashboard");
	});
});
