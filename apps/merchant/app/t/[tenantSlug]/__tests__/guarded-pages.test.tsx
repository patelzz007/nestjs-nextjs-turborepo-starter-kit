// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { pageExit } from "@workspace/client/testing/navigation";
import { LIST_SLOT_INDEX } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { tenantRoutes } from "@/lib/routes";

import AccountPage from "../(settings)/account/page";
import VerificationPage from "../(settings)/settings/verification/page";
import NotificationSettingsPage from "../notifications/settings/page";
import BannedCustomersPage from "../(settings)/settings/banned-customers/page";
import BrandingPage from "../(settings)/settings/branding/page";
import IntegrationsPage from "../(settings)/settings/integrations/page";
import LocationsPage from "../(settings)/settings/locations/page";
import SettingsIndexPage from "../(settings)/settings/page";
import MemberAccessPage from "../(settings)/settings/team/members/[membershipId]/page";
import TeamPage from "../(settings)/settings/team/page";
import EditRolePage from "../(settings)/settings/team/roles/[roleId]/edit/page";
import RoleDetailPage from "../(settings)/settings/team/roles/[roleId]/page";
import NewRolePage from "../(settings)/settings/team/roles/new/page";
import RolesPage from "../(settings)/settings/team/roles/page";
import EditBroadcastPage from "../broadcasts/[broadcastId]/edit/page";
import BroadcastDetailPage from "../broadcasts/[broadcastId]/page";
import NewBroadcastPage from "../broadcasts/new/page";
import BroadcastsPage from "../broadcasts/page";
import TenantRootPage from "../page";
import PaymentDetailPage from "../payments/[paymentId]/page";
import NewPaymentPage from "../payments/new/page";
import PaymentsPage from "../payments/page";
import StoresPage from "../stores/page";
import EditWebhookPage from "../webhooks/[endpointId]/edit/page";
import WebhookDetailPage from "../webhooks/[endpointId]/page";
import WebhooksPage from "../webhooks/page";

const { guardTenantPage, views } = vi.hoisted(() => ({
	guardTenantPage: vi.fn<(tenantSlug: string, route: string) => Promise<React.JSX.Element | null>>(),
	views: vi.fn<(name: string, props: object) => void>(),
}));

/** A client view stand-in that records the props its page handed it. */
function probe(name: string): (props: object) => React.JSX.Element {
	return (props: object): React.JSX.Element => {
		views(name, props);
		return <p>{name}</p>;
	};
}

vi.mock("@/contexts/tenancy/lib/tenant/tenant-page-guard", () => ({ guardTenantPage }));
vi.mock("next/navigation", async (importOriginal) => {
	const { withNavigationSignals } = await import("@workspace/client/testing/navigation");
	return withNavigationSignals(await importOriginal<typeof import("next/navigation")>());
});
vi.mock("@/contexts/tenancy/components/customer-bans/tenant-banned-customers-page-view", () => ({ TenantBannedCustomersPageView: probe("banned-customers") }));
vi.mock("@/contexts/tenancy/components/tenant/tenant-branding-page-view", () => ({ TenantBrandingPageView: probe("branding") }));
vi.mock("@/contexts/tenancy/components/settings/tenant-integrations-view", () => ({ TenantIntegrationsView: probe("integrations") }));
vi.mock("@/contexts/tenancy/components/tenant/tenant-locations-page-view", () => ({ LocationsPageView: probe("locations") }));
vi.mock("@/contexts/tenancy/components/tenant/tenant-settings-index-view", () => ({ TenantSettingsIndexView: probe("settings") }));
vi.mock("@/contexts/tenancy/components/access/team-member-access-page-view", () => ({ TeamMemberAccessPageView: probe("member-access") }));
vi.mock("@/contexts/tenancy/components/tenant/tenant-team-page-view", () => ({ TenantTeamPageView: probe("team") }));
vi.mock("@/contexts/tenancy/components/access/team-role-editor-page-view", () => ({ TeamRoleEditorPageView: probe("role-editor") }));
vi.mock("@/contexts/tenancy/components/access/team-role-detail-page-view", () => ({ TeamRoleDetailPageView: probe("role-detail") }));
vi.mock("@/contexts/notifications/components/merchant-broadcast-editor-pages", () => ({
	MerchantEditBroadcastPageView: probe("edit-broadcast"),
	MerchantNewBroadcastPageView: probe("new-broadcast"),
}));
vi.mock("@/contexts/notifications/components/merchant-broadcast-detail-page-view", () => ({ MerchantBroadcastDetailPageView: probe("broadcast") }));
vi.mock("@/contexts/notifications/components/merchant-broadcasts-page-view", () => ({ MerchantBroadcastsPageView: probe("broadcasts") }));
vi.mock("@/contexts/payments/components/merchant-payment-detail-page-view", () => ({ MerchantPaymentDetailPageView: probe("payment") }));
vi.mock("@/contexts/payments/components/merchant-new-payment-page-view", () => ({ MerchantNewPaymentPageView: probe("new-payment") }));
vi.mock("@/contexts/payments/components/merchant-payments-page-view", () => ({ MerchantPaymentsPageView: probe("payments") }));
vi.mock("@/contexts/tenancy/components/tenant/tenant-stores-page-view", () => ({ TenantStoresPageView: probe("stores") }));
vi.mock("@/contexts/webhooks/components/webhook-endpoint-edit-view", () => ({ WebhookEndpointEditView: probe("edit-webhook") }));
vi.mock("@/contexts/webhooks/components/webhook-endpoint-detail-view", () => ({ WebhookEndpointDetailView: probe("webhook") }));
vi.mock("@/contexts/webhooks/components/webhooks-page-view", () => ({ WebhooksPageView: probe("webhooks") }));
vi.mock("@/contexts/identity/components/email-verification-gate-dialog", () => ({ EmailVerificationGateDialog: (): React.JSX.Element => <p>enrollment dialog</p> }));
vi.mock("@workspace/client/lib/contexts/identity/mfa/security-settings-panel", () => ({
	SecuritySettingsPanel: ({ children }: { readonly children: React.ReactNode }): React.JSX.Element => <div>security panel {children}</div>,
}));
vi.mock("@workspace/client/lib/contexts/privacy", () => ({ PrivacySettingsSections: (): string => "privacy sections" }));
vi.mock("@workspace/client/lib/features/notifications/notification-settings", () => ({ NotificationSettings: (): React.JSX.Element => <p>notification settings</p> }));
vi.mock("@/contexts/tenancy/components/access/merchant-capability-gate", () => ({
	MerchantCapabilityGate: ({ children }: { readonly children: React.ReactNode }): React.JSX.Element => <>{children}</>,
}));
vi.mock("@/contexts/tenancy/components/settings/merchant-kyb-verification-editor", () => ({ MerchantKybVerificationEditor: probe("verification") }));

const TENANT = "acme-coffee";
const ID = "0199a1b2-0000-7000-8000-0000000000a9";

/** A guarded page: the route it guards, the view it renders, and the ids its URL carries. */
interface GuardedPage {
	readonly label: string;
	readonly render: (tenantSlug: string) => Promise<React.JSX.Element>;
	readonly route: string;
	readonly view: string;
	readonly props: object;
}

/** The params of a page whose URL names only the store. */
function params(tenantSlug: string): Promise<{ tenantSlug: string }> {
	return Promise.resolve({ tenantSlug });
}

const PAGES: readonly GuardedPage[] = [
	{
		label: "banned customers",
		render: (slug) => BannedCustomersPage({ params: params(slug) }),
		route: "/settings/banned-customers",
		view: "banned-customers",
		props: {},
	},
	{ label: "branding", render: (slug) => BrandingPage({ params: params(slug) }), route: "/settings/branding", view: "branding", props: {} },
	{ label: "integrations", render: (slug) => IntegrationsPage({ params: params(slug) }), route: "/settings/integrations", view: "integrations", props: {} },
	{ label: "locations", render: (slug) => LocationsPage({ params: params(slug) }), route: "/settings/locations", view: "locations", props: {} },
	{ label: "settings", render: (slug) => SettingsIndexPage({ params: params(slug) }), route: "/settings", view: "settings", props: {} },
	{
		label: "member access",
		render: (slug) => MemberAccessPage({ params: Promise.resolve({ tenantSlug: slug, membershipId: ID }) }),
		route: "/settings/team/members/[membershipId]",
		view: "member-access",
		props: { membershipId: ID },
	},
	{ label: "team", render: (slug) => TeamPage({ params: params(slug) }), route: "/settings/team", view: "team", props: {} },
	{
		label: "role editor",
		render: (slug) => EditRolePage({ params: Promise.resolve({ tenantSlug: slug, roleId: ID }) }),
		route: "/settings/team/roles/[roleId]/edit",
		view: "role-editor",
		props: { roleId: ID },
	},
	{
		label: "role detail",
		render: (slug) => RoleDetailPage({ params: Promise.resolve({ tenantSlug: slug, roleId: ID }) }),
		route: "/settings/team/roles/[roleId]",
		view: "role-detail",
		props: { roleId: ID },
	},
	{ label: "new role", render: (slug) => NewRolePage({ params: params(slug) }), route: "/settings/team/roles/new", view: "role-editor", props: {} },
	{
		label: "edit broadcast",
		render: (slug) => EditBroadcastPage({ params: Promise.resolve({ tenantSlug: slug, broadcastId: ID }) }),
		route: "/broadcasts/[broadcastId]/edit",
		view: "edit-broadcast",
		props: { broadcastId: ID },
	},
	{
		label: "broadcast",
		render: (slug) => BroadcastDetailPage({ params: Promise.resolve({ tenantSlug: slug, broadcastId: ID }) }),
		route: "/broadcasts/[broadcastId]",
		view: "broadcast",
		props: { broadcastId: ID },
	},
	{ label: "new broadcast", render: (slug) => NewBroadcastPage({ params: params(slug) }), route: "/broadcasts/new", view: "new-broadcast", props: {} },
	{ label: "broadcasts", render: (slug) => BroadcastsPage({ params: params(slug) }), route: "/broadcasts", view: "broadcasts", props: {} },
	{
		label: "payment",
		render: (slug) => PaymentDetailPage({ params: Promise.resolve({ tenantSlug: slug, paymentId: ID }) }),
		route: "/payments/[paymentId]",
		view: "payment",
		props: { paymentId: ID },
	},
	{ label: "new payment", render: (slug) => NewPaymentPage({ params: params(slug) }), route: "/payments/new", view: "new-payment", props: {} },
	{ label: "payments", render: (slug) => PaymentsPage({ params: params(slug) }), route: "/payments", view: "payments", props: {} },
	{ label: "stores", render: (slug) => StoresPage({ params: params(slug) }), route: "/stores", view: "stores", props: {} },
	{
		label: "edit webhook",
		render: (slug) => EditWebhookPage({ params: Promise.resolve({ tenantSlug: slug, endpointId: ID }) }),
		route: "/webhooks/[endpointId]/edit",
		view: "edit-webhook",
		props: { endpointId: ID },
	},
	{
		label: "webhook",
		render: (slug) => WebhookDetailPage({ params: Promise.resolve({ tenantSlug: slug, endpointId: ID }) }),
		route: "/webhooks/[endpointId]",
		view: "webhook",
		props: { endpointId: ID },
	},
	{ label: "webhooks", render: (slug) => WebhooksPage({ params: params(slug) }), route: "/webhooks", view: "webhooks", props: {} },
];

beforeEach((): void => {
	guardTenantPage.mockResolvedValue(null);
});

afterEach((): void => {
	cleanup();
	vi.resetAllMocks();
});

describe("guarded tenant pages", () => {
	it.each(PAGES)("the $label page guards $route, then renders its view for the store", async ({ render: renderPage, route, view, props }) => {
		render(await renderPage(TENANT));

		expect(guardTenantPage).toHaveBeenCalledWith(TENANT, route);
		expect(views.mock.lastCall?.[LIST_SLOT_INDEX.first]).toBe(view);
		expect(views.mock.lastCall?.[LIST_SLOT_INDEX.second]).toEqual({ tenantSlug: TENANT, ...props });
	});

	it.each(PAGES)("the $label page shows the guard's answer instead, and renders no view", async ({ render: renderPage }) => {
		guardTenantPage.mockResolvedValue(<p>no access</p>);

		render(await renderPage(TENANT));

		expect(screen.getByText("no access")).toBeTruthy();
		expect(views).not.toHaveBeenCalled();
	});
});

describe("settings pages built from several parts", () => {
	it("frames the member's security settings, with the enrollment dialog", async () => {
		render(await AccountPage({ params: params(TENANT) }));

		expect(guardTenantPage).toHaveBeenCalledWith(TENANT, "/account");
		expect(screen.getByRole("heading", { name: "Security" })).toBeTruthy();
		expect(screen.getByText("enrollment dialog")).toBeTruthy();
		expect(screen.getByText("security panel privacy sections")).toBeTruthy();
	});

	it("shows the member's own notification settings", async () => {
		render(await NotificationSettingsPage({ params: params(TENANT) }));

		expect(guardTenantPage).toHaveBeenCalledWith(TENANT, "/notifications/settings");
		expect(screen.getByText("notification settings")).toBeTruthy();
	});

	it("frames the business verification editor for the store", async () => {
		render(await VerificationPage({ params: params(TENANT) }));

		expect(guardTenantPage).toHaveBeenCalledWith(TENANT, "/settings/verification");
		expect(screen.getByRole("heading", { name: "Business verification" })).toBeTruthy();
		expect(views).toHaveBeenCalledWith("verification", { tenantSlug: TENANT });
	});

	it.each([
		["security", AccountPage],
		["notification settings", NotificationSettingsPage],
		["verification", VerificationPage],
	])("the %s page shows the guard's answer instead", async (_label, page) => {
		guardTenantPage.mockResolvedValue(<p>no access</p>);

		render(await page({ params: params(TENANT) }));

		expect(screen.getByText("no access")).toBeTruthy();
	});
});

describe("tenant pages that only redirect", () => {
	it("sends the tenant's root to its dashboard", async () => {
		await expect(
			pageExit(async (): Promise<void> => {
				render(await TenantRootPage({ params: params(TENANT) }));
			}),
		).resolves.toEqual({ kind: "redirect", url: tenantRoutes(TENANT).dashboard });
	});

	it("sends the roles list to the roles tab of the team page", async () => {
		await expect(
			pageExit(async (): Promise<void> => {
				render(await RolesPage({ params: params(TENANT) }));
			}),
		).resolves.toEqual({ kind: "redirect", url: `${tenantRoutes(TENANT).settings.team}?tab=roles` });
	});

	it.each([
		["root", TenantRootPage],
		["roles list", RolesPage],
	])("the %s shows the guard's answer instead of redirecting", async (_label, page) => {
		guardTenantPage.mockResolvedValue(<p>no access</p>);

		render(await page({ params: params(TENANT) }));

		expect(screen.getByText("no access")).toBeTruthy();
	});
});
