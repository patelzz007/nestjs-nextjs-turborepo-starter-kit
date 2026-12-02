// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { LocationResponseSchema, type LocationResponse, type LocationStatus } from "@workspace/shared";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LocationList } from "@/contexts/tenancy/components/tenant/tenant-location-list";
import { locationFixture } from "@/testing/tenant-context";
import { STORE_A, STORE_B } from "@/testing/terminals";

function location(overrides: Partial<LocationResponse> & { readonly status?: LocationStatus } = {}, store = STORE_A): LocationResponse {
	return LocationResponseSchema.parse({ ...locationFixture(store), ...overrides });
}

/** The card that shows a store's name. */
function card(name: string): HTMLElement {
	const heading = screen.getByText(name);
	const container = heading.closest("[data-slot=card]");
	if (!(container instanceof HTMLElement)) {
		throw new Error(`no card for ${name}`);
	}
	return container;
}

function renderList(element: React.JSX.Element): void {
	render(element, { wrapper: UiKitTestProviders });
}

afterEach((): void => {
	cleanup();
});

describe("LocationList", () => {
	it("says so when the business has no stores yet", () => {
		renderList(<LocationList locations={[]} />);

		expect(screen.getByText("No locations have been added to this tenant yet.")).toBeTruthy();
	});

	it.each([
		["ACTIVE", "Active"],
		["PENDING_APPROVAL", "Pending review"],
		["REJECTED", "Rejected"],
		["INACTIVE", "Inactive"],
	] satisfies readonly (readonly [LocationStatus, string])[])("labels a %s store as %s", (status, label) => {
		renderList(<LocationList locations={[location({ status, rejectionReason: status === "REJECTED" ? "Blurry photo" : null })]} />);

		expect(within(card(STORE_A.name)).getByText(label)).toBeTruthy();
	});

	it("shows the address, the city, the phone and the primary mark when the store has them", () => {
		renderList(<LocationList locations={[location({ isPrimary: true, addressText: "1 Jalan Ampang", city: "KUALA_LUMPUR", contactPhone: "+60312345678" })]} />);

		const shown = card(STORE_A.name);
		expect(within(shown).getByText("Primary")).toBeTruthy();
		expect(within(shown).getByText("1 Jalan Ampang")).toBeTruthy();
		expect(within(shown).getByText("Kuala Lumpur")).toBeTruthy();
		expect(within(shown).getByText("+60312345678")).toBeTruthy();
	});

	it("leaves out what the store does not have", () => {
		renderList(<LocationList locations={[location({ isPrimary: false, addressText: null, city: null, contactPhone: null })]} />);

		const shown = card(STORE_A.name);
		expect(within(shown).queryByText("Primary")).toBeNull();
		expect(within(shown).queryByText("Kuala Lumpur")).toBeNull();
	});

	it("explains a pending store is hidden from customers until approved", () => {
		renderList(<LocationList locations={[location({ status: "PENDING_APPROVAL" })]} />);

		expect(screen.getByText("This store is hidden from customers until the platform team approves it.")).toBeTruthy();
	});

	it("gives a rejected store's reason and lets it be edited and sent again", () => {
		const rejected = location({ status: "REJECTED", rejectionReason: "Address does not match the licence" });
		const onEditRejected = vi.fn<(location: LocationResponse) => void>();
		renderList(<LocationList locations={[rejected]} onEditRejected={onEditRejected} />);

		expect(screen.getByText("Reason: Address does not match the licence")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Edit and resubmit" }));
		expect(onEditRejected).toHaveBeenCalledWith(rejected);
	});

	it("offers no resubmit without a handler, nor for a store that is not rejected, and no reason it was not given", () => {
		renderList(<LocationList locations={[location({ status: "REJECTED", rejectionReason: null }), location({ status: "ACTIVE" }, STORE_B)]} />);

		expect(screen.queryByRole("button", { name: "Edit and resubmit" })).toBeNull();
		expect(screen.queryByText(/^Reason:/u)).toBeNull();
	});

	it("marks which stores a member limited to some stores may use", () => {
		renderList(<LocationList locations={[location(), location({}, STORE_B)]} membershipLocationScopeType="SELECTED" membershipLocationIds={[STORE_A.id]} showAccessHints />);

		expect(within(card(STORE_A.name)).getByText("Your access")).toBeTruthy();
		expect(within(card(STORE_B.name)).getByText("No access")).toBeTruthy();
	});

	it("marks no access for a member of every store, or when hints are off", () => {
		renderList(<LocationList locations={[location()]} membershipLocationScopeType="ALL_LOCATIONS" showAccessHints />);
		expect(screen.queryByText("Your access")).toBeNull();
		cleanup();

		renderList(<LocationList locations={[location()]} membershipLocationScopeType="SELECTED" />);
		expect(screen.queryByText("No access")).toBeNull();
	});
});
