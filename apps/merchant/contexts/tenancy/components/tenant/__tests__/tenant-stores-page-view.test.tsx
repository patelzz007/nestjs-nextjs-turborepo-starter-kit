// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { flushUrlUpdates } from "@workspace/client/testing/flush-url-updates";
import type { TenantRewardMembershipResponse } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TenantStoresPageView } from "@/contexts/tenancy/components/tenant/tenant-stores-page-view";
import { tenantRoutes } from "@/lib/routes";
import { membershipFixture, renderWithAuthorization, TEST_ORG_SLUG } from "@/testing/authorization";
import { busyRegionAnnouncements } from "@/testing/skeleton";

const { membershipsQuery } = vi.hoisted(() => ({ membershipsQuery: vi.fn() }));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({ api: { tenants: { membershipsBootstrap: { useQuery: membershipsQuery } } } }),
}));

const OTHER_STORE: TenantRewardMembershipResponse = {
	...membershipFixture("CASHIER"),
	tenantSlug: "brew-bros",
	displayName: "Brew Bros",
	tenantId: "1d3b6c4e-2f0a-4b8e-9c71-5a2d8e6f4b10",
};
const META = { correlationId: "corr-1", timestamp: 1_792_368_000_000 };

function storesPage(stores: readonly TenantRewardMembershipResponse[], totalPages: number): object {
	return {
		isPending: false,
		isSuccess: true,
		isPlaceholderData: false,
		data: {
			data: stores,
			meta: { ...META, limit: 20, total: totalPages * 20, page: 1, totalPages, nextCursor: totalPages > 1 ? "cursor-2" : null, hasNext: totalPages > 1, hasPrevious: false },
		},
	};
}

beforeEach((): void => {
	window.history.replaceState(null, "", `/t/${TEST_ORG_SLUG}/stores`);
	membershipsQuery.mockReturnValue(storesPage([membershipFixture("OWNER"), OTHER_STORE], 1));
});

afterEach((): void => {
	cleanup();
	membershipsQuery.mockReset();
});

describe("TenantStoresPageView", () => {
	it("lists the member's stores, marks the current one and links each to its dashboard", () => {
		renderWithAuthorization(<TenantStoresPageView tenantSlug={TEST_ORG_SLUG} />, { role: "OWNER" });

		expect(membershipsQuery).toHaveBeenLastCalledWith({ page: 1, limit: 20 }, expect.anything());
		const other = screen.getByRole("link", { name: /Brew Bros/u });
		expect(other.getAttribute("href")).toBe(tenantRoutes("brew-bros").dashboard);
		expect(within(screen.getByRole("link", { name: /Acme Coffee|Current/u })).getByText("Current")).toBeDefined();
		expect(screen.queryByRole("navigation", { name: "Store pages" })).toBeNull();
	});

	it("pages through the URL when the member has more stores than one page", async () => {
		membershipsQuery.mockReturnValue(storesPage([OTHER_STORE], 2));
		renderWithAuthorization(<TenantStoresPageView tenantSlug={TEST_ORG_SLUG} />, { role: "OWNER" });

		fireEvent.click(within(screen.getByRole("navigation", { name: "Store pages" })).getByRole("button", { name: "Next" }));

		await flushUrlUpdates();
		expect(new URLSearchParams(window.location.search).get("page")).toBe("2");
	});

	it("draws placeholder rows while the stores load, without a count", () => {
		membershipsQuery.mockReturnValue({ isPending: true, isSuccess: false, isPlaceholderData: false, data: undefined });
		renderWithAuthorization(<TenantStoresPageView tenantSlug={TEST_ORG_SLUG} />, { role: "OWNER" });

		expect(busyRegionAnnouncements()).toHaveLength(1);
		expect(screen.getByText("Every store you belong to. Open one to switch to it.")).toBeDefined();
	});

	it("says when the member belongs to no store", () => {
		membershipsQuery.mockReturnValue(storesPage([], 1));
		renderWithAuthorization(<TenantStoresPageView tenantSlug={TEST_ORG_SLUG} />, { role: "OWNER" });

		expect(screen.getByText("You don't belong to any store yet.")).toBeDefined();
	});

	it("puts a typed search in the URL once typing settles, starting from the first page", async () => {
		renderWithAuthorization(<TenantStoresPageView tenantSlug={TEST_ORG_SLUG} />, { role: "OWNER" });

		fireEvent.change(screen.getByLabelText("Search stores"), { target: { value: "  brew " } });

		await waitFor(() => {
			expect(new URLSearchParams(window.location.search).get("search")).toBe("brew");
		});
	});

	it("says when no store matches the search in the URL", () => {
		window.history.replaceState(null, "", `/t/${TEST_ORG_SLUG}/stores?search=zzz`);
		membershipsQuery.mockReturnValue(storesPage([], 1));
		renderWithAuthorization(<TenantStoresPageView tenantSlug={TEST_ORG_SLUG} />, { role: "OWNER" });

		expect(membershipsQuery).toHaveBeenLastCalledWith({ page: 1, limit: 20, search: "zzz" }, expect.anything());
		expect(screen.getByText("No store matches your search.")).toBeDefined();
	});
});
