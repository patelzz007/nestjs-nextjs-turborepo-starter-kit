// @vitest-environment jsdom
import { cleanup, screen } from "@testing-library/react";
import { MERCHANT_CAPABILITY, type MembershipRole, type TenantContextResponse } from "@workspace/shared";
import * as React from "react";
import { afterEach, describe, expect, it } from "vitest";

import { TenantDashboardPageView } from "@/contexts/tenancy/components/tenant/tenant-dashboard-page-view";
import { TENANT_ROLE_LABELS } from "@/contexts/tenancy/lib/tenant/role-labels";
import { renderWithAuthorization, TEST_ORG_SLUG } from "@/testing/authorization";
import { STORE_A_LOCATION, STORE_B_LOCATION, tenantContextFixture, TEST_TENANT_ID } from "@/testing/tenant-context";

const WITH_PROFILE: TenantContextResponse = {
	...tenantContextFixture({
		locations: [
			{ ...STORE_A_LOCATION, isPrimary: false },
			{ ...STORE_B_LOCATION, isPrimary: true },
		],
	}),
	merchantProfile: {
		tenantId: TEST_TENANT_ID,
		legalName: "Acme Coffee Sdn Bhd",
		category: "cafe",
		city: "KUALA_LUMPUR",
		kybStatus: "APPROVED",
		contactEmail: "owner@acme.example",
		contactPhone: null,
	},
};

function renderDashboard(context: TenantContextResponse | null, role: MembershipRole = "OWNER", contextError = false): void {
	renderWithAuthorization(<TenantDashboardPageView tenantSlug={TEST_ORG_SLUG} context={context} contextError={contextError} />, { role });
}

afterEach((): void => {
	cleanup();
});

describe("TenantDashboardPageView", () => {
	it("introduces the business, the member's role, its stores and its verification", () => {
		renderDashboard(WITH_PROFILE);

		expect(screen.getByRole("heading", { name: "Acme Coffee" })).toBeTruthy();
		expect(screen.getByText(TENANT_ROLE_LABELS.OWNER)).toBeTruthy();
		expect(screen.getByText(`Primary: ${STORE_B_LOCATION.name}`)).toBeTruthy();
		expect(screen.getByText("2 locations under this tenant.")).toBeTruthy();
		expect(screen.getByText("owner@acme.example")).toBeTruthy();
		expect(screen.getByText("Verification:")).toBeTruthy();
		expect(screen.getByRole("link", { name: /Manage locations/u })).toBeTruthy();
	});

	it("takes the first store as the main one when none is marked, and speaks of one store in the singular", () => {
		renderDashboard(tenantContextFixture({ locations: [{ ...STORE_A_LOCATION, isPrimary: false }], locationScopeType: "SELECTED", locationIds: [STORE_A_LOCATION.id] }));

		expect(screen.getByText(`Primary: ${STORE_A_LOCATION.name}`)).toBeTruthy();
		expect(screen.getByText("1 location under this tenant.")).toBeTruthy();
		expect(screen.getByText("1 selected")).toBeTruthy();
		expect(screen.queryByText("Verification:")).toBeNull();
	});

	it("says so plainly for a business with no stores and no profile yet", () => {
		renderDashboard(tenantContextFixture({ locations: [] }));

		expect(screen.getByText("No locations yet")).toBeTruthy();
		expect(screen.queryByText(/under this tenant\./u)).toBeNull();
		expect(screen.getByText("All locations")).toBeTruthy();
	});

	it("explains a context it could not load, naming the business by its address", () => {
		renderDashboard(null, "OWNER", true);

		expect(screen.getByText("Could not load tenant context")).toBeTruthy();
		expect(screen.getByRole("heading", { name: TEST_ORG_SLUG })).toBeTruthy();
		expect(screen.getByRole("link", { name: /Go to merchant home/u })).toBeTruthy();
	});

	it("offers a view-only link to the stores for a role that cannot change them", () => {
		renderWithAuthorization(<TenantDashboardPageView tenantSlug={TEST_ORG_SLUG} context={WITH_PROFILE} />, {
			role: "MANAGER",
			capabilities: [MERCHANT_CAPABILITY.viewDashboard, MERCHANT_CAPABILITY.viewLocations],
		});

		expect(screen.getByRole("link", { name: /View locations/u })).toBeTruthy();
		expect(screen.queryByRole("link", { name: /Manage locations/u })).toBeNull();
	});
});
