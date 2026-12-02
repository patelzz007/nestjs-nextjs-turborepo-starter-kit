// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { STORE_A_LOCATION } from "@/testing/tenant-context";

interface LocationProbe {
	locationId: string | undefined;
	activeLocation: typeof STORE_A_LOCATION | undefined;
	canSelectAllLocations: boolean;
}

const location = vi.hoisted((): LocationProbe => ({ locationId: undefined, activeLocation: undefined, canSelectAllLocations: true }));

vi.mock("@/features/tenant-context/facade", () => ({ useMerchantLocation: (): LocationProbe => location }));

const { MerchantLocationScopeBanner } = await import("@/components/layout/merchant-location-scope-banner");

afterEach(() => {
	cleanup();
});

describe("MerchantLocationScopeBanner", () => {
	it("explains 'All locations' to a member offered it, and says nothing to one who isn't", () => {
		location.canSelectAllLocations = true;
		const { unmount } = render(<MerchantLocationScopeBanner filteredNote="Only this store's rewards." allStoresNote="Rewards of every store." />);
		expect(screen.getByText("Rewards of every store.")).toBeTruthy();
		unmount();

		location.canSelectAllLocations = false;
		const { container } = render(<MerchantLocationScopeBanner filteredNote="Only this store's rewards." allStoresNote="Rewards of every store." />);
		expect(container.textContent).toBe("");
	});

	it("names the store the page is filtered to", () => {
		location.locationId = STORE_A_LOCATION.id;
		location.activeLocation = STORE_A_LOCATION;

		render(<MerchantLocationScopeBanner filteredNote="Only this store's rewards." allStoresNote="Rewards of every store." />);

		expect(screen.getByText(/Only this store's rewards\./u)).toBeTruthy();
	});
});
