// @vitest-environment jsdom
// The rest of the routes' `loading.tsx` files: each draws its page's skeleton as one busy region while the page
// guard runs. The skeletons themselves are pinned in `loading.test.tsx`; here each route must show one.
import { cleanup, render } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import type * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import MerchantBannedCustomersLoading from "@/app/t/[tenantSlug]/(settings)/settings/banned-customers/loading";
import MerchantEditBroadcastLoading from "@/app/t/[tenantSlug]/broadcasts/[broadcastId]/edit/loading";
import MerchantBroadcastDetailLoading from "@/app/t/[tenantSlug]/broadcasts/[broadcastId]/loading";
import MerchantBroadcastsLoading from "@/app/t/[tenantSlug]/broadcasts/loading";
import MerchantNewBroadcastLoading from "@/app/t/[tenantSlug]/broadcasts/new/loading";
import MerchantNotificationSettingsLoading from "@/app/t/[tenantSlug]/notifications/settings/loading";
import MerchantPaymentDetailLoading from "@/app/t/[tenantSlug]/payments/[paymentId]/loading";
import MerchantPaymentsLoading from "@/app/t/[tenantSlug]/payments/loading";
import MerchantNewPaymentLoading from "@/app/t/[tenantSlug]/payments/new/loading";
import MerchantStoresLoading from "@/app/t/[tenantSlug]/stores/loading";
import { busyRegionAnnouncements } from "@/testing/skeleton";

/** A desktop viewport with motion allowed (jsdom has no `matchMedia`). */
function desktopMediaQueryList(query: string): Pick<MediaQueryList, "matches" | "media" | "addEventListener" | "removeEventListener"> {
	return { matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() };
}

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

const ROUTES: readonly (readonly [string, () => React.JSX.Element])[] = [
	["/settings/banned-customers", MerchantBannedCustomersLoading],
	["/broadcasts", MerchantBroadcastsLoading],
	["/broadcasts/[broadcastId]", MerchantBroadcastDetailLoading],
	["/broadcasts/[broadcastId]/edit", MerchantEditBroadcastLoading],
	["/broadcasts/new", MerchantNewBroadcastLoading],
	["/notifications/settings", MerchantNotificationSettingsLoading],
	["/payments", MerchantPaymentsLoading],
	["/payments/[paymentId]", MerchantPaymentDetailLoading],
	["/payments/new", MerchantNewPaymentLoading],
	["/stores", MerchantStoresLoading],
];

describe("route loading skeletons", () => {
	it.each(ROUTES)("%s shows one busy loading region", (_route: string, Loading: () => React.JSX.Element) => {
		vi.stubGlobal("matchMedia", desktopMediaQueryList);
		render(
			<UiKitTestProviders>
				<Loading />
			</UiKitTestProviders>,
		);

		expect(busyRegionAnnouncements()).toHaveLength(1);
	});
});
