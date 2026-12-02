// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { MERCHANT_CAPABILITY, type LocationResponse, type TenantContextResponse } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MERCHANT_LOCATIONS_LOADING_LABELS } from "@/components/loading/merchant-page-skeletons";
import type { LocationRequestFormProps } from "@/contexts/tenancy/components/tenant/tenant-location-request-form";
import { LocationsPageView } from "@/contexts/tenancy/components/tenant/tenant-locations-page-view";
import { renderWithAuthorization, TEST_ORG_SLUG } from "@/testing/authorization";
import { busyRegionAnnouncements } from "@/testing/skeleton";
import { contextQueryState, locationFixture, STORE_A_LOCATION, tenantContextFixture } from "@/testing/tenant-context";
import { STORE_B } from "@/testing/terminals";

const state = vi.hoisted((): { context: object } => ({ context: {} }));
const { refetch, form } = vi.hoisted(() => ({
	refetch: vi.fn<() => Promise<void>>(),
	form: vi.fn<(props: LocationRequestFormProps) => void>(),
}));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({ api: { tenants: { context: { useQuery: (): object => ({ ...state.context, refetch }) } } } }),
}));
// The request form has its own suite: here it is a probe whose success and cancel the page reacts to.
vi.mock("@/contexts/tenancy/components/tenant/tenant-location-request-form", () => ({
	LocationRequestForm: (props: LocationRequestFormProps): React.JSX.Element => {
		form(props);
		return <p>{props.mode === "create" ? "new store form" : `resubmit form for ${props.location?.name ?? ""}`}</p>;
	},
}));

const REJECTED: LocationResponse = { ...locationFixture(STORE_B, "REJECTED"), rejectionReason: "Blurry licence" };
const TWO: TenantContextResponse = tenantContextFixture({ locations: [STORE_A_LOCATION, REJECTED] });

function renderPage(role: "OWNER" | "CASHIER" = "OWNER"): void {
	renderWithAuthorization(
		<LocationsPageView tenantSlug={TEST_ORG_SLUG} />,
		role === "OWNER" ? { role } : { role: "CASHIER", capabilities: [MERCHANT_CAPABILITY.viewLocations] },
	);
}

function lastForm(): LocationRequestFormProps {
	const [props] = form.mock.lastCall ?? [];
	if (props === undefined) {
		throw new Error("no form was rendered");
	}
	return props;
}

beforeEach((): void => {
	state.context = contextQueryState(TWO);
	refetch.mockResolvedValue(undefined);
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("LocationsPageView", () => {
	it("counts the active stores against every recorded one, and the member's scope", () => {
		renderPage();

		expect(screen.getByText(/has/u, { selector: "p" }).textContent).toBe("Acme Coffee has 1 active store and 2 total recorded locations.");
		expect(screen.getByText("All locations")).toBeTruthy();
	});

	it("speaks in the plural for several active stores and several selected ones", () => {
		const secondActive = { ...STORE_A_LOCATION, id: "0199a1b2-0000-7000-8000-0000000000c9", code: "acme-mont-kiara", name: "Acme Coffee — Mont Kiara" };
		state.context = contextQueryState(
			tenantContextFixture({ locations: [STORE_A_LOCATION, secondActive], locationScopeType: "SELECTED", locationIds: [STORE_A_LOCATION.id, secondActive.id] }),
		);
		renderPage();

		expect(screen.getByText(/has/u, { selector: "p" }).textContent).toBe("Acme Coffee has 2 active stores and 2 total recorded locations.");
		expect(screen.getByText("2 selected locations")).toBeTruthy();
	});

	it("speaks in the singular for one store, and counts a member's selected stores", () => {
		state.context = contextQueryState(tenantContextFixture({ locations: [STORE_A_LOCATION], locationScopeType: "SELECTED", locationIds: [STORE_A_LOCATION.id] }));
		renderPage();

		expect(screen.getByText(/has/u, { selector: "p" }).textContent).toBe("Acme Coffee has 1 active store and 1 total recorded location.");
		expect(screen.getByText("1 selected location")).toBeTruthy();
	});

	it("opens the new store form, closes it, and refreshes once a request is sent", () => {
		renderPage();

		fireEvent.click(screen.getByRole("button", { name: "Add store" }));
		expect(screen.getByText("new store form")).toBeTruthy();
		act((): void => {
			lastForm().onCancel?.();
		});
		expect(screen.queryByText("new store form")).toBeNull();

		fireEvent.click(screen.getByRole("button", { name: "Add store" }));
		fireEvent.click(screen.getByRole("button", { name: "Close form" }));
		expect(screen.queryByText("new store form")).toBeNull();

		fireEvent.click(screen.getByRole("button", { name: "Add store" }));
		act((): void => {
			lastForm().onSuccess?.();
		});
		expect(refetch).toHaveBeenCalledTimes(1);
		expect(screen.queryByText("new store form")).toBeNull();
	});

	it("resubmits a rejected store in place of the new store form, and drops it on cancel", () => {
		renderPage();
		fireEvent.click(screen.getByRole("button", { name: "Add store" }));

		fireEvent.click(screen.getByRole("button", { name: "Edit and resubmit" }));
		expect(screen.getByText(`resubmit form for ${STORE_B.name}`)).toBeTruthy();
		expect(screen.queryByText("new store form")).toBeNull();

		act((): void => {
			lastForm().onCancel?.();
		});
		expect(screen.queryByText(`resubmit form for ${STORE_B.name}`)).toBeNull();
	});

	it("lets a member who may only look see the stores, saying why they cannot add any", () => {
		renderPage("CASHIER");

		expect(screen.getByText(/Your role can view store locations/u)).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Add store" })).toBeNull();
		expect(screen.queryByRole("button", { name: "Edit and resubmit" })).toBeNull();
	});

	it("shows placeholders while loading, and says when the stores could not be loaded", () => {
		state.context = { data: undefined, isLoading: true, isError: false };
		renderPage();
		expect(busyRegionAnnouncements()).toContain(MERCHANT_LOCATIONS_LOADING_LABELS.loading);
		cleanup();

		state.context = { data: undefined, isLoading: false, isError: true };
		renderPage();
		expect(screen.getByText("Could not load locations")).toBeTruthy();
	});
});
