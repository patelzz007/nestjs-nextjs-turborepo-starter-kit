// @vitest-environment jsdom
// The merchant's page: its summary (status, KYB, city, owner, members, when it joined) over its lifecycle, a
// placeholder while either loads, and a way back when either could not load. The lifecycle panel is a probe: it has
// its own suite.
import { cleanup, render, screen, within } from "@testing-library/react";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { AdminMerchantDetailResponseSchema, type AdminMerchantDetailResponse, type TenantLifecycleResponse } from "@workspace/shared";
import type * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ROUTES } from "@/lib/routes";

import MerchantDetailView from "../merchant-detail";

interface QueryAnswer<TData> {
	readonly data: { readonly data: TData } | undefined;
	readonly isLoading: boolean;
}

const TENANT_ID = "0193f2c4-0000-7000-8000-00000000aa01";

let merchantAnswer: QueryAnswer<AdminMerchantDetailResponse>;
let lifecycleAnswer: QueryAnswer<TenantLifecycleResponse>;

function merchantQuery(): QueryAnswer<AdminMerchantDetailResponse> {
	return merchantAnswer;
}

function lifecycleQuery(): QueryAnswer<TenantLifecycleResponse> {
	return lifecycleAnswer;
}

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({ api: { rewardsAdmin: { getTenant: { useQuery: merchantQuery }, getTenantLifecycle: { useQuery: lifecycleQuery } } } }),
}));

function LifecyclePanelProbe(): React.JSX.Element {
	return <section aria-label="Lifecycle" />;
}

vi.mock("../merchant-lifecycle-panel", () => ({ MerchantLifecyclePanel: LifecyclePanelProbe }));

function merchant(fields: Partial<AdminMerchantDetailResponse> = {}): AdminMerchantDetailResponse {
	return AdminMerchantDetailResponseSchema.parse({
		id: TENANT_ID,
		businessName: "Sunrise Cafe",
		legalName: "Sunrise Cafe Sdn Bhd",
		category: "Cafe",
		addressText: null,
		city: "MELAKA",
		kybStatus: "APPROVED",
		status: "ACTIVE",
		contactEmail: "hello@sunrise.example",
		contactPhone: null,
		kybFields: null,
		documents: [],
		locations: [],
		ownerUserId: null,
		ownerEmail: "owner@sunrise.example",
		ownerFullName: "Siti Owner",
		memberCount: 4,
		createdAt: 1_786_300_000_000,
		updatedAt: 1_786_300_000_000,
		isDeleted: false,
		deletedAt: null,
		...fields,
	});
}

/** An active merchant's lifecycle: nothing suspended, banned or appealed. */
const LIFECYCLE: TenantLifecycleResponse = { tenantId: TENANT_ID, lifecycleState: "ACTIVE", deletionGraceEndsAt: null, suspension: null, ban: null, appeals: [] };

function renderPage(): void {
	render(<MerchantDetailView tenantId={TENANT_ID} />, { wrapper: ClientTestProviders });
}

function summaryValue(label: string): string {
	const term = screen.getByText(label, { selector: "dt" });
	return term.nextElementSibling?.textContent ?? "";
}

beforeEach((): void => {
	merchantAnswer = { data: { data: merchant() }, isLoading: false };
	lifecycleAnswer = { data: { data: LIFECYCLE }, isLoading: false };
});

afterEach((): void => {
	cleanup();
});

describe("MerchantDetailView", () => {
	it("summarises the merchant over its lifecycle, with a link to its KYB review", () => {
		renderPage();

		expect(screen.getByRole("heading", { name: "Sunrise Cafe" })).toBeTruthy();
		expect(screen.getByText("Sunrise Cafe Sdn Bhd")).toBeTruthy();
		expect(summaryValue("Owner")).toBe("Siti Owner");
		expect(summaryValue("Members")).toBe("4");
		expect(screen.getByRole("link", { name: "KYB review" }).getAttribute("href")).toBe(ROUTES.merchants.verificationFor(TENANT_ID));
		expect(screen.getByRole("region", { name: "Lifecycle" })).toBeTruthy();
	});

	it("falls back to the category without a legal name, and to the owner's email (or a dash) without a name", () => {
		merchantAnswer = { data: { data: merchant({ legalName: null, ownerFullName: null }) }, isLoading: false };
		renderPage();
		expect(screen.getByText("Cafe")).toBeTruthy();
		expect(summaryValue("Owner")).toBe("owner@sunrise.example");
		cleanup();

		merchantAnswer = { data: { data: merchant({ ownerFullName: null, ownerEmail: null }) }, isLoading: false };
		renderPage();
		expect(summaryValue("Owner")).toBe("—");
	});

	it("draws a placeholder while the merchant or its lifecycle loads", () => {
		merchantAnswer = { data: undefined, isLoading: true };
		renderPage();
		expect(screen.queryByRole("heading", { name: "Sunrise Cafe" })).toBeNull();
		cleanup();

		lifecycleAnswer = { data: undefined, isLoading: true };
		merchantAnswer = { data: { data: merchant() }, isLoading: false };
		renderPage();
		expect(screen.queryByRole("heading", { name: "Sunrise Cafe" })).toBeNull();
	});

	it("says when the merchant or its lifecycle could not load, with a way back", () => {
		merchantAnswer = { data: undefined, isLoading: false };
		renderPage();
		expect(within(screen.getByRole("alert")).getByRole("link", { name: "Back to merchants" }).getAttribute("href")).toBe(ROUTES.merchants.list);
		cleanup();

		lifecycleAnswer = { data: undefined, isLoading: false };
		merchantAnswer = { data: { data: merchant() }, isLoading: false };
		renderPage();
		expect(screen.getByRole("alert").textContent).toMatch(/^Failed to load the merchant\./u);
	});
});
