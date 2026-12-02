// @vitest-environment jsdom
// The panel's thin route files: index routes that redirect to their first section, the catch-all that is a 404, the
// two not-found pages, the settings layout, and the pages that only hand their view the route's id (a broadcast id is
// validated first; a malformed one is a 404). Views are probes that print the props they were given.
import { cleanup, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ROUTES } from "@/lib/routes";

import RootNotFound from "../../not-found";
import PanelNotFound from "../not-found";
import PanelHomePage from "../(home)/page";
import SettingsSectionLayout from "../(settings)/layout";
import AccountIndexPage from "../(settings)/account/page";
import AccountSecurityPage from "../(settings)/account/security/page";
import TierSettingsPage from "../(settings)/settings/tiers/page";
import PanelCatchAll from "../[...slug]/page";
import CatalogIndexPage from "../catalog/page";
import CreateCategoryPage from "../catalog/categories/new/page";
import CreateProductPage from "../catalog/products/new/page";
import EmailsIndexPage from "../emails/page";
import BroadcastsAdminPage from "../emails/broadcasts/page";
import BroadcastDetailPage from "../emails/broadcasts/[id]/page";
import EditBroadcastPage from "../emails/broadcasts/[id]/edit/page";
import NewBroadcastPage from "../emails/broadcasts/new/page";
import AdminNotificationSettingsPage from "../notifications/settings/page";
import OperationsIndexPage from "../operations/page";
import OperationsAlertsPage from "../operations/alerts/page";
import OperationsBackupsPage from "../operations/backups/page";
import OperationsCachePage from "../operations/cache/page";
import OperationsLoadTestsPage from "../operations/load-tests/page";
import OperationsQueuesPage from "../operations/queues/page";
import OperationsRateLimitsPage from "../operations/rate-limits/page";
import OperationsServersPage from "../operations/servers/page";
import OperationsStatusPage from "../operations/status/page";
import NewStatusIncidentPage from "../operations/status/new/page";
import ReleasesIndexPage from "../releases/page";
import DynamicConfigsPage from "../releases/configs/page";
import ExperimentsPage from "../releases/experiments/page";
import ExperimentPage from "../releases/experiments/[id]/page";
import EditExperimentPage from "../releases/experiments/[id]/edit/page";
import NewExperimentPage from "../releases/experiments/new/page";
import FeatureFlagsPage from "../releases/flags/page";
import FlagGroupsPage from "../releases/groups/page";
import FlagGroupPage from "../releases/groups/[id]/page";
import EditFlagGroupPage from "../releases/groups/[id]/edit/page";
import NewFlagGroupPage from "../releases/groups/new/page";
import PromotionPage from "../releases/promotion/page";
import RewardsIndexPage from "../rewards/page";

const { showcaseEnabled } = vi.hoisted(() => ({ showcaseEnabled: vi.fn<(flag: string) => Promise<boolean>>() }));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
	notFound: (): void => {
		throw new Error("NEXT_NOT_FOUND");
	},
	redirect: (url: string): void => {
		throw new Error(`NEXT_REDIRECT ${url}`);
	},
}));
vi.mock("@/lib/server/feature-flag-settings", () => ({ isFeatureEnabled: showcaseEnabled }));

/** A view replaced by a region named after it, printing the props it was given (children render inside). */
function probe(name: string): (props: { readonly children?: React.ReactNode }) => React.JSX.Element {
	function Probe({ children, ...props }: { readonly children?: React.ReactNode }): React.JSX.Element {
		return (
			<section aria-label={name}>
				<pre>{JSON.stringify(props)}</pre>
				{children}
			</section>
		);
	}
	return Probe;
}

vi.mock("../(home)/dashboard-gallery", () => ({ default: probe("DashboardGallery") }));
vi.mock("@/components/settings/admin-settings-shell", () => ({ AdminSettingsShell: probe("AdminSettingsShell") }));
vi.mock("@workspace/client/lib/contexts/identity/mfa/security-settings-panel", () => ({ SecuritySettingsPanel: probe("SecuritySettingsPanel") }));
vi.mock("@workspace/client/lib/contexts/privacy", () => ({ PrivacySettingsSections: probe("PrivacySettingsSections") }));
vi.mock("@workspace/client/lib/features/notifications/notification-settings", () => ({ NotificationSettings: probe("NotificationSettings") }));
vi.mock("@/contexts/tiers", () => ({ TierSettingsView: probe("TierSettingsView") }));
vi.mock("@/contexts/catalog/components/category-editor", () => ({ CreateCategoryView: probe("CreateCategoryView") }));
vi.mock("@/contexts/catalog/components/product-editor", () => ({ CreateProductView: probe("CreateProductView") }));
vi.mock("@/contexts/notifications/components/broadcasts-admin-view", () => ({ BroadcastsAdminView: probe("BroadcastsAdminView") }));
vi.mock("@/contexts/notifications/components/platform-broadcast-pages", () => ({
	PlatformBroadcastDetailView: probe("PlatformBroadcastDetailView"),
	EditPlatformBroadcastView: probe("EditPlatformBroadcastView"),
	NewPlatformBroadcastView: probe("NewPlatformBroadcastView"),
}));
vi.mock("@/contexts/operations/components/ops-alerts-view", () => ({ OpsAlertsView: probe("OpsAlertsView") }));
vi.mock("@/contexts/operations/components/backups-view", () => ({ BackupsView: probe("BackupsView") }));
vi.mock("@/contexts/operations/components/cache-view", () => ({ CacheView: probe("CacheView") }));
vi.mock("@/contexts/operations/components/load-tests-view", () => ({ LoadTestsView: probe("LoadTestsView") }));
vi.mock("@/contexts/operations/components/queues-view", () => ({ QueuesView: probe("QueuesView") }));
vi.mock("@/contexts/operations/components/rate-limits-view", () => ({ RateLimitsView: probe("RateLimitsView") }));
vi.mock("@/contexts/operations/components/operations-overview", () => ({ OperationsOverview: probe("OperationsOverview") }));
vi.mock("@/contexts/operations/components/status-page/status-incidents-view", () => ({ StatusIncidentsView: probe("StatusIncidentsView") }));
vi.mock("@/contexts/operations/components/status-page/new-status-incident-form", () => ({ NewStatusIncidentForm: probe("NewStatusIncidentForm") }));
vi.mock("@/contexts/releases", () => ({
	DynamicConfigsList: probe("DynamicConfigsList"),
	ExperimentsList: probe("ExperimentsList"),
	ExperimentDetailView: probe("ExperimentDetailView"),
	ExperimentFormPage: probe("ExperimentFormPage"),
	FeatureFlagsList: probe("FeatureFlagsList"),
	FlagGroupsList: probe("FlagGroupsList"),
	FlagGroupDetailView: probe("FlagGroupDetailView"),
	FlagGroupFormPage: probe("FlagGroupFormPage"),
	PromotionImport: probe("PromotionImport"),
}));

const ID = "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b3a01";

/** Route params as Next.js passes them. */
function idParams(id: string): { readonly params: Promise<{ readonly id: string }> } {
	return { params: Promise.resolve({ id }) };
}

/** The props the named view was rendered with, as printed by its probe. */
function propsOf(view: string): string {
	return screen.getByRole("region", { name: view }).querySelector("pre")?.textContent ?? "";
}

afterEach((): void => {
	cleanup();
	showcaseEnabled.mockReset();
});

describe("index routes", () => {
	it.each([
		["/account", AccountIndexPage, ROUTES.account.security],
		["/catalog", CatalogIndexPage, ROUTES.catalog.products.list],
		["/emails", EmailsIndexPage, ROUTES.emails.templates],
		["/operations", OperationsIndexPage, ROUTES.operations.servers],
		["/releases", ReleasesIndexPage, ROUTES.releases.flags],
		["/rewards", RewardsIndexPage, ROUTES.rewards.review],
	])("%s sends the visitor to its first section", (_route: string, page: () => React.ReactNode, target: string) => {
		expect(page).toThrow(`NEXT_REDIRECT ${target}`);
	});

	it("an unmatched panel URL is a 404", () => {
		expect(PanelCatchAll).toThrow("NEXT_NOT_FOUND");
	});
});

describe("not-found pages", () => {
	it("outside the panel, offers the way back to the login page", () => {
		render(<RootNotFound />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("link", { name: "Back to login" }).getAttribute("href")).toBe(ROUTES.home);
	});

	it("inside the panel, offers the way back to the dashboard", () => {
		render(<PanelNotFound />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("link", { name: "Back to dashboard" }).getAttribute("href")).toBe(ROUTES.home);
	});
});

describe("the dashboard page", () => {
	it.each([true, false])("shows the component showcase only when its flag is on (%s)", async (enabled: boolean) => {
		showcaseEnabled.mockResolvedValue(enabled);

		render(await PanelHomePage());

		expect(propsOf("DashboardGallery")).toBe(JSON.stringify({ showShowcase: enabled }));
	});
});

describe("the settings pages", () => {
	it("draws every settings section inside the settings shell", () => {
		render(<SettingsSectionLayout>the section</SettingsSectionLayout>);

		expect(screen.getByRole("region", { name: "AdminSettingsShell" }).textContent).toContain("the section");
	});

	it("/account/security puts the privacy sections inside the security panel, under its header", () => {
		render(<AccountSecurityPage />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("heading", { name: "Security" })).toBeTruthy();
		const panel = screen.getByRole("region", { name: "SecuritySettingsPanel" });
		expect(panel.querySelector('[aria-label="PrivacySettingsSections"]')).not.toBeNull();
	});
});

/** A page that only draws its view, with the props the view must be given. */
interface ViewPageCase {
	readonly route: string;
	readonly page: () => React.JSX.Element | Promise<React.JSX.Element>;
	readonly view: string;
	readonly props: object;
}

const VIEW_PAGES: readonly ViewPageCase[] = [
	{ route: "/settings/tiers", page: TierSettingsPage, view: "TierSettingsView", props: {} },
	{ route: "/catalog/categories/new", page: CreateCategoryPage, view: "CreateCategoryView", props: {} },
	{ route: "/catalog/products/new", page: CreateProductPage, view: "CreateProductView", props: {} },
	{ route: "/emails/broadcasts", page: BroadcastsAdminPage, view: "BroadcastsAdminView", props: {} },
	{
		route: "/emails/broadcasts/[id]",
		page: (): Promise<React.JSX.Element> => BroadcastDetailPage(idParams(ID)),
		view: "PlatformBroadcastDetailView",
		props: { broadcastId: ID },
	},
	{
		route: "/emails/broadcasts/[id]/edit",
		page: (): Promise<React.JSX.Element> => EditBroadcastPage(idParams(ID)),
		view: "EditPlatformBroadcastView",
		props: { broadcastId: ID },
	},
	{ route: "/emails/broadcasts/new", page: NewBroadcastPage, view: "NewPlatformBroadcastView", props: {} },
	{ route: "/notifications/settings", page: AdminNotificationSettingsPage, view: "NotificationSettings", props: {} },
	{ route: "/operations/alerts", page: OperationsAlertsPage, view: "OpsAlertsView", props: {} },
	{ route: "/operations/backups", page: OperationsBackupsPage, view: "BackupsView", props: {} },
	{ route: "/operations/cache", page: OperationsCachePage, view: "CacheView", props: {} },
	{ route: "/operations/load-tests", page: OperationsLoadTestsPage, view: "LoadTestsView", props: {} },
	{ route: "/operations/queues", page: OperationsQueuesPage, view: "QueuesView", props: {} },
	{ route: "/operations/rate-limits", page: OperationsRateLimitsPage, view: "RateLimitsView", props: {} },
	{ route: "/operations/servers", page: OperationsServersPage, view: "OperationsOverview", props: {} },
	{ route: "/operations/status", page: OperationsStatusPage, view: "StatusIncidentsView", props: {} },
	{ route: "/operations/status/new", page: NewStatusIncidentPage, view: "NewStatusIncidentForm", props: {} },
	{ route: "/releases/configs", page: DynamicConfigsPage, view: "DynamicConfigsList", props: {} },
	{ route: "/releases/experiments", page: ExperimentsPage, view: "ExperimentsList", props: {} },
	{
		route: "/releases/experiments/[id]",
		page: (): Promise<React.JSX.Element> => ExperimentPage(idParams("exp-1")),
		view: "ExperimentDetailView",
		props: { experimentId: "exp-1" },
	},
	{
		route: "/releases/experiments/[id]/edit",
		page: (): Promise<React.JSX.Element> => EditExperimentPage(idParams("exp-1")),
		view: "ExperimentFormPage",
		props: { experimentId: "exp-1" },
	},
	{ route: "/releases/experiments/new", page: NewExperimentPage, view: "ExperimentFormPage", props: { experimentId: null } },
	{ route: "/releases/flags", page: FeatureFlagsPage, view: "FeatureFlagsList", props: {} },
	{ route: "/releases/groups", page: FlagGroupsPage, view: "FlagGroupsList", props: {} },
	{ route: "/releases/groups/[id]", page: (): Promise<React.JSX.Element> => FlagGroupPage(idParams("group-1")), view: "FlagGroupDetailView", props: { groupId: "group-1" } },
	{
		route: "/releases/groups/[id]/edit",
		page: (): Promise<React.JSX.Element> => EditFlagGroupPage(idParams("group-1")),
		view: "FlagGroupFormPage",
		props: { groupId: "group-1" },
	},
	{ route: "/releases/groups/new", page: NewFlagGroupPage, view: "FlagGroupFormPage", props: { groupId: null } },
	{ route: "/releases/promotion", page: PromotionPage, view: "PromotionImport", props: {} },
];

describe("pages that hand off to their view", () => {
	it.each(VIEW_PAGES.map((pageCase): [string, ViewPageCase] => [pageCase.route, pageCase]))("%s draws its view", async (_route: string, pageCase: ViewPageCase) => {
		render(await pageCase.page());

		expect(propsOf(pageCase.view)).toBe(JSON.stringify(pageCase.props));
	});

	it.each([
		["/emails/broadcasts/[id]", (): Promise<React.JSX.Element> => BroadcastDetailPage(idParams("nope"))],
		["/emails/broadcasts/[id]/edit", (): Promise<React.JSX.Element> => EditBroadcastPage(idParams("nope"))],
	])("%s is a 404 for a malformed broadcast id", async (_route: string, page: () => Promise<React.JSX.Element>) => {
		await expect(page()).rejects.toThrow("NEXT_NOT_FOUND");
	});
});
