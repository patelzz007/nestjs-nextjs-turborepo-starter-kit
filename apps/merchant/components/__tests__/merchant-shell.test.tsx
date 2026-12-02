// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { ApiPaginatedMetaSchema, epochMs, type ApiPaginatedMeta, type TenantRewardMembershipResponse } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MerchantShell } from "@/components/merchant-shell";
import type { MerchantSidebarPanelProps } from "@/components/layout/merchant-sidebar-panel";
import { membershipFixture, TEST_ORG_SLUG } from "@/testing/authorization";

interface MembershipsAnswer {
	readonly data: { readonly data: readonly TenantRewardMembershipResponse[]; readonly meta: ApiPaginatedMeta } | undefined;
	readonly isLoading: boolean;
	readonly isFetched: boolean;
}

const state = vi.hoisted((): { memberships: MembershipsAnswer; user: { readonly id: string } | null } => ({
	memberships: { data: undefined, isLoading: true, isFetched: false },
	user: { id: "0199a1b2-0000-7000-8000-0000000000f1" },
}));
const { sidebar, switchTenant, lifecycle } = vi.hoisted(() => ({
	sidebar: vi.fn<(props: MerchantSidebarPanelProps) => void>(),
	switchTenant: vi.fn<(slug: string) => void>(),
	lifecycle: vi.fn<(props: { readonly membership: TenantRewardMembershipResponse }) => void>(),
}));

function Passthrough({ children }: { readonly children?: React.ReactNode }): React.JSX.Element {
	return <>{children}</>;
}

vi.mock("next/navigation", () => ({ usePathname: (): string => `/t/${TEST_ORG_SLUG}/dashboard` }));
vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuthUser: (): { readonly id: string } | null => state.user,
	useAuth: (): object => ({ api: { tenants: { membershipsBootstrap: { useQuery: (): MembershipsAnswer => state.memberships } } } }),
}));
vi.mock("@/contexts/tenancy/lib/tenant/use-switch-tenant", () => ({ useSwitchTenant: (): ((slug: string) => void) => switchTenant }));
// The providers and the chrome have their own suites: here the shell's own choice of what to show is under test.
vi.mock("@/features/tenant-context/facade", () => ({ TenantContextProvider: Passthrough, TenantRequestScope: (): null => null }));
vi.mock("@/components/merchant-feature-flags", () => ({ MerchantFeatureFlags: Passthrough }));
vi.mock("@/contexts/tenancy/components/access/merchant-authorization-provider", () => ({ MerchantAuthorizationProvider: Passthrough }));
vi.mock("@/components/common/merchant-breadcrumb", () => ({ MerchantBreadcrumbProvider: Passthrough }));
vi.mock("@/components/merchant-shell-banners", () => ({ MerchantShellBanners: (): React.JSX.Element => <p>banners</p> }));
vi.mock("@/components/impersonation/impersonate-user-panel", () => ({ ImpersonateUserPanel: (): React.JSX.Element => <p>impersonate panel</p> }));
vi.mock("@/components/layout/merchant-topbar", () => ({ MerchantTopbar: (): React.JSX.Element => <p>topbar</p> }));
vi.mock("@/contexts/tenancy/components/access/merchant-capability-gate", () => ({ MerchantAccessLoading: (): React.JSX.Element => <p>access loading</p> }));
vi.mock("@/components/layout/merchant-sidebar-panel", () => ({
	MerchantSidebarPanel: (props: MerchantSidebarPanelProps): React.JSX.Element => {
		sidebar(props);
		return <p>sidebar</p>;
	},
}));
vi.mock("@/contexts/tenancy/components/lifecycle/tenant-lifecycle-screen", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/contexts/tenancy/components/lifecycle/tenant-lifecycle-screen")>()),
	TenantLifecycleScreen: (props: { readonly membership: TenantRewardMembershipResponse }): React.JSX.Element => {
		lifecycle(props);
		return <p>lifecycle screen</p>;
	},
}));
vi.mock("@workspace/client/lib/features/sidebar/store-bound-panel-shell", () => ({
	StoreBoundAppPanelShell: ({
		banner,
		sidebar: side,
		topbar,
		children,
	}: Readonly<Record<"banner" | "sidebar" | "topbar" | "children", React.ReactNode>>): React.JSX.Element => (
		<div>
			{banner}
			{side}
			{topbar}
			<main>{children}</main>
		</div>
	),
}));

function meta(total: number, hasNext: boolean): ApiPaginatedMeta {
	return ApiPaginatedMetaSchema.parse({
		correlationId: "test",
		timestamp: epochMs(1),
		limit: 20,
		total,
		page: 1,
		totalPages: hasNext ? 2 : 1,
		nextCursor: null,
		hasNext,
		hasPrevious: false,
	});
}

function loaded(memberships: readonly TenantRewardMembershipResponse[], listMeta: ApiPaginatedMeta = meta(memberships.length, false)): MembershipsAnswer {
	return { data: { data: memberships, meta: listMeta }, isLoading: false, isFetched: true };
}

function renderShell(): void {
	render(
		<MerchantShell tenantSlug={TEST_ORG_SLUG} initialLocationId={null} initialUser={{ name: "Ada", email: "ada@example.com" }}>
			<p>page</p>
		</MerchantShell>,
	);
}

beforeEach((): void => {
	state.memberships = loaded([membershipFixture("OWNER")]);
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("MerchantShell", () => {
	it("shows the page inside the chrome, handing the sidebar the member's stores and the way to switch", () => {
		state.memberships = loaded([membershipFixture("OWNER")], meta(25, true));
		renderShell();

		expect(screen.getByRole("main").textContent).toBe("page");
		expect(screen.getByText("banners")).toBeTruthy();
		expect(screen.getByText("topbar")).toBeTruthy();
		const [props] = sidebar.mock.lastCall ?? [];
		expect(props).toMatchObject({ hasMoreStores: true, tenantSlug: TEST_ORG_SLUG, onStoreChange: switchTenant, initialUser: { name: "Ada", email: "ada@example.com" } });
		expect(props?.memberships).toHaveLength(1);
	});

	it("still draws the chrome while the signed-in profile is not known yet (the palette has no owner then)", () => {
		state.user = null;
		renderShell();

		expect(screen.getByRole("main").textContent).toBe("page");
		state.user = { id: "0199a1b2-0000-7000-8000-0000000000f1" };
	});

	it("waits for the memberships before deciding anything", () => {
		state.memberships = { data: undefined, isLoading: true, isFetched: false };
		renderShell();

		expect(screen.getByRole("main").textContent).toBe("access loading");
	});

	it("explains a signed-in person with no store, and offers impersonation", () => {
		state.memberships = loaded([]);
		renderShell();

		expect(screen.getByText("No merchant membership found")).toBeTruthy();
		expect(screen.getByText("impersonate panel")).toBeTruthy();
	});

	it("replaces every page with the lifecycle screen while the store is suspended", () => {
		const suspended: TenantRewardMembershipResponse = { ...membershipFixture("OWNER"), lifecycleState: "SUSPENDED" };
		state.memberships = loaded([suspended]);
		renderShell();

		expect(screen.getByRole("main").textContent).toBe("lifecycle screen");
		expect(lifecycle).toHaveBeenCalledWith({ membership: suspended });
	});

	it("ignores another store's suspension", () => {
		const otherSuspended: TenantRewardMembershipResponse = { ...membershipFixture("OWNER"), tenantSlug: "other-shop", lifecycleState: "SUSPENDED" };
		state.memberships = loaded([membershipFixture("OWNER"), otherSuspended]);
		renderShell();

		expect(screen.getByRole("main").textContent).toBe("page");
	});
});
