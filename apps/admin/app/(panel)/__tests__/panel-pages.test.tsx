// @vitest-environment jsdom
// The panel's server pages: each validates its route params (a malformed id is a 404 and never reaches the API),
// asks the API for exactly what its URL names, and hands that to its client view. The views are probes that print
// the props they were given; the admin server caller records every query.
import { cleanup, render, screen } from "@testing-library/react";
import { epochMs, type EmailPreviewListResponse, type EmailTemplateKey, type Envelope } from "@workspace/shared";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LOAD_TEST_COMPARE_PARAMS } from "@/lib/routes";

import PanelError from "../error";
import PanelLayout from "../layout";
import AccountGithubPage from "../(settings)/account/github/page";
import AccountProfilePage from "../(settings)/account/profile/page";
import AccessControlPage from "../(settings)/settings/access/page";
import SettingsIndexPage from "../(settings)/settings/page";
import AnalyticsPage from "../analytics/page";
import AuditLogDetailPage from "../audit-logs/[id]/page";
import DataChangeDetailPage from "../audit-logs/changes/[id]/page";
import AuditLogsPage from "../audit-logs/page";
import EditCategoryPage from "../catalog/categories/[id]/edit/page";
import CategoryDetailPage from "../catalog/categories/[id]/page";
import CategoriesPage from "../catalog/categories/page";
import EditProductPage from "../catalog/products/[id]/edit/page";
import ProductDetailPage from "../catalog/products/[id]/page";
import ProductsPage from "../catalog/products/page";
import KanbanLoading from "../components/kanban-board/loading";
import KanbanPage from "../components/kanban-board/page";
import EditKanbanTaskPage from "../components/kanban-board/tasks/[id]/edit/page";
import KanbanTaskPage from "../components/kanban-board/tasks/[id]/page";
import EmailLogPage from "../emails/log/page";
import EmailTemplatesPage from "../emails/templates/page";
import MerchantDetailPage from "../merchants/[id]/page";
import MerchantsPage from "../merchants/page";
import StoreRequestsPage from "../merchants/store-requests/page";
import VerificationPage from "../merchants/verification/page";
import DocsSyncRunPage from "../operations/docs-sync/[id]/page";
import DocsSyncPage from "../operations/docs-sync/page";
import LoadTestPage from "../operations/load-tests/[id]/page";
import LoadTestComparePage from "../operations/load-tests/compare/page";
import ServerPage from "../operations/servers/[id]/page";
import StatusIncidentPage from "../operations/status/[id]/page";
import EditConfigPage from "../releases/configs/[id]/edit/page";
import ConfigPage from "../releases/configs/[id]/page";
import EditFlagPage from "../releases/flags/[id]/edit/page";
import FlagPage from "../releases/flags/[id]/page";
import RewardReviewDetailPage from "../rewards/review/[id]/page";
import RewardsReviewPage from "../rewards/review/page";
import MfaRecoveryPage from "../users/mfa-recovery/page";
import UsersPage from "../users/page";
import SupportAccessPage from "../users/support-access/page";
import ReceivedWebhookPage from "../webhooks/received/[id]/page";
import ReceivedWebhooksPage from "../webhooks/received/page";

/** Every query the pages make answers with this. */
const ENVELOPE: Envelope<{ readonly id: string }> = { success: true, data: { id: "loaded" }, meta: { correlationId: "fixture", timestamp: epochMs(1_790_000_000_000) } };

/** A session the auth helpers answer with. */
type SessionAnswer =
	| { readonly kind: "signed-out" }
	| { readonly kind: "unavailable" }
	| {
			readonly kind: "signed-in";
			readonly session: {
				readonly permissions: { readonly data: { readonly capabilities: readonly string[] } };
				readonly profile: { readonly data: { readonly isSuperAdmin: boolean } };
			};
	  };

/** What the recorded queries answer: a loaded record, or the email template list. */
type QueryAnswer = Envelope<{ readonly id: string }> | Envelope<EmailPreviewListResponse>;

const { query } = vi.hoisted(() => ({ query: vi.fn<(input?: object) => Promise<QueryAnswer>>() }));

/** The email template list as the API answers it: these templates, in this order. */
function templateList(keys: readonly EmailTemplateKey[]): Envelope<EmailPreviewListResponse> {
	return {
		...ENVELOPE,
		data: { templates: keys.map((key) => ({ key, label: key, description: key, sampleTo: "jane@example.com", sampleSubject: key })) },
	};
}

vi.mock("next/navigation", () => ({
	notFound: (): void => {
		throw new Error("NEXT_NOT_FOUND");
	},
	redirect: (url: string): void => {
		throw new Error(`NEXT_REDIRECT ${url}`);
	},
}));
vi.mock("next/headers", () => ({ cookies: (): Promise<object> => Promise.resolve({ get: (): undefined => undefined }) }));
vi.mock("@/lib/auth-server", () => ({
	getServerUser: (): Promise<null> => Promise.resolve(null),
	loadAdminServerSession: (): Promise<SessionAnswer> => Promise.resolve(currentSession()),
}));
vi.mock("@/lib/server/feature-flag-settings", () => ({ loadEnabledFeatureFlags: (): Promise<readonly string[]> => Promise.resolve([]) }));

/** One recorded query endpoint: `.query(input)`. */
const endpoint = (): { readonly query: typeof query } => ({ query });

vi.mock("@/lib/admin-server-api", () => ({
	createAdminServerCaller: (): object => ({
		admin: { roles: { list: endpoint() }, permissions: { list: endpoint() } },
		auth: { profile: endpoint(), adminUsers: endpoint(), adminMfaRecoveryRequests: endpoint() },
		auditLogs: { detail: endpoint() },
		auditTrail: { list: endpoint() },
		dataChanges: { detail: endpoint() },
		docsPublishing: { overview: endpoint(), runs: endpoint(), run: endpoint() },
		email: { logList: endpoint(), previewList: endpoint(), previewDetail: endpoint() },
		githubPullRequests: { account: endpoint() },
		kanban: { board: endpoint(), task: endpoint() },
		product: { list: endpoint(), detail: endpoint() },
		receivedWebhooks: { list: endpoint(), detail: endpoint() },
		rewardsAdmin: {
			analyticsDashboard: endpoint(),
			getReward: endpoint(),
			getTenant: endpoint(),
			getTenantLifecycle: endpoint(),
			listLocationRequests: endpoint(),
			listTenants: endpoint(),
			pendingRewards: endpoint(),
		},
		sampleCategory: { list: endpoint(), detail: endpoint() },
		supportAccess: { list: endpoint() },
	}),
}));

/** A client view replaced by a region named after it, printing the props it was given (children render inside). */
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

vi.mock("@/components/layout/dashboard-shell", () => ({ DashboardShell: probe("DashboardShell") }));
vi.mock("@/contexts/integrations-github", () => ({ GithubTokenPanel: probe("GithubTokenPanel") }));
vi.mock("@/contexts/identity/components/profile-view", () => ({ ProfileView: probe("ProfileView") }));
vi.mock("@/contexts/identity/components/users-all-table", () => ({ default: probe("UsersAllTable") }));
vi.mock("@/contexts/identity/components/security/mfa-recovery-queue", () => ({ MfaRecoveryQueue: probe("MfaRecoveryQueue") }));
vi.mock("@/contexts/authorization", () => ({ SupportAccessConsole: probe("SupportAccessConsole") }));
vi.mock("@/contexts/authorization/components/access-control-panel", () => ({ default: probe("AccessControlPanel") }));
vi.mock("@/contexts/reporting/components/platform-analytics-dashboard", () => ({ PlatformAnalyticsDashboard: probe("PlatformAnalyticsDashboard") }));
vi.mock("@/contexts/audit/components/audit-log-detail", () => ({ default: probe("AuditLogDetailView") }));
vi.mock("@/contexts/audit/components/data-change-detail", () => ({ default: probe("DataChangeDetailView") }));
vi.mock("@/contexts/audit/components/audit-log-table", () => ({ default: probe("AuditLogView") }));
vi.mock("@/contexts/catalog/components/category-editor", () => ({ EditCategoryView: probe("EditCategoryView") }));
vi.mock("@/contexts/catalog/components/sample-category-detail-view", () => ({ default: probe("SampleCategoryDetailView") }));
vi.mock("@/contexts/catalog/components/sample-category-view", () => ({ default: probe("SampleCategoryView") }));
vi.mock("@/contexts/catalog/components/product-editor", () => ({ EditProductView: probe("EditProductView") }));
vi.mock("@/contexts/catalog/components/product-detail-view", () => ({ default: probe("ProductDetailView") }));
vi.mock("@/contexts/catalog/components/product-view", () => ({ default: probe("ProductView") }));
vi.mock("@/contexts/kanban/components/kanban-board-view", () => ({ KanbanBoardView: probe("KanbanBoardView") }));
vi.mock("@/contexts/kanban/components/edit-kanban-task-view", () => ({ EditKanbanTaskView: probe("EditKanbanTaskView") }));
vi.mock("@/contexts/kanban/components/kanban-task-detail-view", () => ({ KanbanTaskDetailView: probe("KanbanTaskDetailView") }));
vi.mock("@/contexts/notifications/components/email-log-table", () => ({ default: probe("EmailLogView") }));
vi.mock("@/contexts/notifications/components/email-templates", () => ({ default: probe("EmailPreviewView") }));
vi.mock("@/contexts/tenancy/components/merchant-detail", () => ({ default: probe("MerchantDetailView") }));
vi.mock("@/contexts/tenancy/components/merchants-all-table", () => ({ default: probe("MerchantsAllTable") }));
vi.mock("@/contexts/tenancy/components/location-requests-panel", () => ({ default: probe("LocationRequestsPanel") }));
vi.mock("@/contexts/tenancy/components/kyb-review-panel", () => ({ default: probe("KybReviewPanel") }));
vi.mock("@/contexts/docs-publishing/components/docs-sync-run-detail", () => ({ default: probe("DocsSyncRunDetailView") }));
vi.mock("@/contexts/docs-publishing/components/docs-sync-view", () => ({ default: probe("DocsSyncView") }));
vi.mock("@/contexts/operations/components/load-test-detail", () => ({ LoadTestDetail: probe("LoadTestDetail"), LoadTestCompare: probe("LoadTestCompare") }));
vi.mock("@/contexts/operations/components/server-detail", () => ({ ServerDetail: probe("ServerDetail") }));
vi.mock("@/contexts/operations/components/status-page/status-incident-detail", () => ({ StatusIncidentDetail: probe("StatusIncidentDetail") }));
vi.mock("@/contexts/releases", () => ({
	ConfigFormPage: probe("ConfigFormPage"),
	DynamicConfigDetailView: probe("DynamicConfigDetailView"),
	FeatureFlagDetailView: probe("FeatureFlagDetailView"),
	FlagRulesFormPage: probe("FlagRulesFormPage"),
}));
vi.mock("@/contexts/rewards/components/reward-review-detail", () => ({ default: probe("RewardReviewDetailView") }));
vi.mock("@/contexts/rewards/components/pending-rewards-panel", () => ({ default: probe("PendingRewardsPanel") }));
vi.mock("@/contexts/webhooks/components/received-webhook-detail", () => ({ default: probe("ReceivedWebhookDetailView") }));
vi.mock("@/contexts/webhooks/components/received-webhooks-table", () => ({ default: probe("ReceivedWebhooksView") }));

const ID = "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b3a01";
const OTHER_ID = "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b3a02";

/** The session the auth helpers answer with in the current test. */
let sessionAnswer: SessionAnswer = { kind: "signed-out" };

function currentSession(): SessionAnswer {
	return sessionAnswer;
}

function signedIn(isSuperAdmin: boolean): SessionAnswer {
	return { kind: "signed-in", session: { permissions: { data: { capabilities: [] } }, profile: { data: { isSuperAdmin } } } };
}

/** Route params as Next.js passes them. */
function idParams(id: string): { readonly params: Promise<{ readonly id: string }> } {
	return { params: Promise.resolve({ id }) };
}

/** A URL query as Next.js passes it. */
function search(queryString: string): { readonly searchParams: Promise<Record<string, string>> } {
	return { searchParams: Promise.resolve(Object.fromEntries(new URLSearchParams(queryString))) };
}

/** The props the named view was rendered with, as printed by its probe. */
function propsOf(view: string): string {
	return screen.getByRole("region", { name: view }).querySelector("pre")?.textContent ?? "";
}

afterEach((): void => {
	cleanup();
	query.mockReset();
	sessionAnswer = { kind: "signed-out" };
});

/** A page, how to call it, the view it hands off to and what that view must be given. */
interface PageCase {
	readonly name: string;
	readonly page: () => Promise<React.JSX.Element>;
	readonly view: string;
	readonly props: readonly string[];
}

const PAGE_CASES: readonly PageCase[] = [
	{ name: "/account/github", page: (): Promise<React.JSX.Element> => AccountGithubPage(), view: "GithubTokenPanel", props: ['"initialAccount"'] },
	{ name: "/account/profile", page: (): Promise<React.JSX.Element> => AccountProfilePage(), view: "ProfileView", props: ['"loaded"'] },
	{
		name: "/settings/access",
		page: (): Promise<React.JSX.Element> => AccessControlPage(search("")),
		view: "AccessControlPanel",
		props: ['"initialRoles"', '"initialPermissions"'],
	},
	{ name: "/analytics", page: (): Promise<React.JSX.Element> => AnalyticsPage(search("")), view: "PlatformAnalyticsDashboard", props: ['"nowMs"', '"initialDashboard"'] },
	{
		name: "/audit-logs/[id]",
		page: (): Promise<React.JSX.Element> => AuditLogDetailPage(idParams(ID)),
		view: "AuditLogDetailView",
		props: [`"id":"${ID}"`, '"initialRecord"'],
	},
	{ name: "/audit-logs/changes/[id]", page: (): Promise<React.JSX.Element> => DataChangeDetailPage(idParams(ID)), view: "DataChangeDetailView", props: [`"id":"${ID}"`] },
	{ name: "/audit-logs", page: (): Promise<React.JSX.Element> => AuditLogsPage(search("")), view: "AuditLogView", props: ['"initialPage"'] },
	{ name: "/catalog/categories/[id]/edit", page: (): Promise<React.JSX.Element> => EditCategoryPage(idParams(ID)), view: "EditCategoryView", props: [`"${ID}"`] },
	{ name: "/catalog/categories/[id]", page: (): Promise<React.JSX.Element> => CategoryDetailPage(idParams(ID)), view: "SampleCategoryDetailView", props: [`"${ID}"`] },
	{ name: "/catalog/categories", page: (): Promise<React.JSX.Element> => CategoriesPage(search("")), view: "SampleCategoryView", props: ['"initialPage"'] },
	{ name: "/catalog/products/[id]/edit", page: (): Promise<React.JSX.Element> => EditProductPage(idParams(ID)), view: "EditProductView", props: [`"${ID}"`] },
	{
		name: "/catalog/products/[id]",
		page: (): Promise<React.JSX.Element> => ProductDetailPage(idParams(ID)),
		view: "ProductDetailView",
		props: [`"id":"${ID}"`, '"initialProduct"'],
	},
	{ name: "/catalog/products", page: (): Promise<React.JSX.Element> => ProductsPage(search("")), view: "ProductView", props: ['"initialPage"'] },
	{ name: "/components/kanban-board", page: (): Promise<React.JSX.Element> => KanbanPage(search("")), view: "KanbanBoardView", props: ['"initialBoard"'] },
	{
		name: "/components/kanban-board/tasks/[id]/edit",
		page: (): Promise<React.JSX.Element> => EditKanbanTaskPage(idParams(ID)),
		view: "EditKanbanTaskView",
		props: [`"${ID}"`],
	},
	{ name: "/components/kanban-board/tasks/[id]", page: (): Promise<React.JSX.Element> => KanbanTaskPage(idParams(ID)), view: "KanbanTaskDetailView", props: [`"${ID}"`] },
	{ name: "/emails/log", page: (): Promise<React.JSX.Element> => EmailLogPage(search("")), view: "EmailLogView", props: ['"initialPage"'] },
	{
		name: "/merchants/[id]",
		page: (): Promise<React.JSX.Element> => MerchantDetailPage(idParams(ID)),
		view: "MerchantDetailView",
		props: [`"tenantId":"${ID}"`, '"initialMerchant"', '"initialLifecycle"'],
	},
	{ name: "/merchants", page: (): Promise<React.JSX.Element> => MerchantsPage(search("")), view: "MerchantsAllTable", props: ['"initialPage"'] },
	{ name: "/merchants/store-requests", page: (): Promise<React.JSX.Element> => StoreRequestsPage(), view: "LocationRequestsPanel", props: ['"loaded"'] },
	{ name: "/merchants/verification", page: (): Promise<React.JSX.Element> => VerificationPage(), view: "KybReviewPanel", props: ['"loaded"'] },
	{ name: "/operations/docs-sync/[id]", page: (): Promise<React.JSX.Element> => DocsSyncRunPage(idParams(ID)), view: "DocsSyncRunDetailView", props: [`"${ID}"`] },
	{ name: "/operations/docs-sync", page: (): Promise<React.JSX.Element> => DocsSyncPage(search("")), view: "DocsSyncView", props: ['"initialOverview"', '"initialPage"'] },
	{ name: "/operations/load-tests/[id]", page: (): Promise<React.JSX.Element> => LoadTestPage(idParams(ID)), view: "LoadTestDetail", props: [`"${ID}"`] },
	{
		name: "/operations/load-tests/compare",
		page: (): Promise<React.JSX.Element> => LoadTestComparePage(search(`${LOAD_TEST_COMPARE_PARAMS.left}=${ID}&${LOAD_TEST_COMPARE_PARAMS.right}=${OTHER_ID}`)),
		view: "LoadTestCompare",
		props: [`"leftId":"${ID}"`, `"rightId":"${OTHER_ID}"`],
	},
	{ name: "/operations/servers/[id]", page: (): Promise<React.JSX.Element> => ServerPage(idParams(ID)), view: "ServerDetail", props: [`"serverId":"${ID}"`] },
	{ name: "/operations/status/[id]", page: (): Promise<React.JSX.Element> => StatusIncidentPage(idParams(ID)), view: "StatusIncidentDetail", props: [`"incidentId":"${ID}"`] },
	{
		name: "/releases/configs/[id]/edit",
		page: (): Promise<React.JSX.Element> => EditConfigPage(idParams("reward-claim-cta")),
		view: "ConfigFormPage",
		props: ['"reward-claim-cta"'],
	},
	{
		name: "/releases/configs/[id]",
		page: (): Promise<React.JSX.Element> => ConfigPage(idParams("reward-claim-cta")),
		view: "DynamicConfigDetailView",
		props: ['"configKey":"reward-claim-cta"'],
	},
	{
		name: "/releases/flags/[id]/edit",
		page: (): Promise<React.JSX.Element> => EditFlagPage(idParams("showcase")),
		view: "FlagRulesFormPage",
		props: ['"flagKey":"showcase"'],
	},
	{ name: "/releases/flags/[id]", page: (): Promise<React.JSX.Element> => FlagPage(idParams("showcase")), view: "FeatureFlagDetailView", props: ['"flagKey":"showcase"'] },
	{
		name: "/rewards/review/[id]",
		page: (): Promise<React.JSX.Element> => RewardReviewDetailPage(idParams(ID)),
		view: "RewardReviewDetailView",
		props: [`"rewardId":"${ID}"`, '"initialReward"'],
	},
	{ name: "/rewards/review", page: (): Promise<React.JSX.Element> => RewardsReviewPage(search("")), view: "PendingRewardsPanel", props: ['"initialPage"'] },
	{ name: "/users/mfa-recovery", page: (): Promise<React.JSX.Element> => MfaRecoveryPage(search("")), view: "MfaRecoveryQueue", props: ['"initialPage"'] },
	{ name: "/users", page: (): Promise<React.JSX.Element> => UsersPage(search("")), view: "UsersAllTable", props: ['"initialPage"'] },
	{ name: "/users/support-access", page: (): Promise<React.JSX.Element> => SupportAccessPage(search("")), view: "SupportAccessConsole", props: ['"initialPage"'] },
	{ name: "/webhooks/received/[id]", page: (): Promise<React.JSX.Element> => ReceivedWebhookPage(idParams(ID)), view: "ReceivedWebhookDetailView", props: [`"${ID}"`] },
	{ name: "/webhooks/received", page: (): Promise<React.JSX.Element> => ReceivedWebhooksPage(search("")), view: "ReceivedWebhooksView", props: ['"initialPage"'] },
];

describe("the panel's server pages", () => {
	it.each(PAGE_CASES.map((pageCase): [string, PageCase] => [pageCase.name, pageCase]))(
		"%s hands its view what it loaded",
		async (_name: string, pageCase: PageCase): Promise<void> => {
			query.mockResolvedValue(ENVELOPE);

			render(await pageCase.page());

			const props = propsOf(pageCase.view);
			for (const expected of pageCase.props) {
				expect(props).toContain(expected);
			}
		},
	);

	/** Pages whose `[id]` is checked before the API is asked: each with a malformed id. */
	const MALFORMED: readonly [string, () => Promise<React.JSX.Element>][] = [
		["/audit-logs/[id]", (): Promise<React.JSX.Element> => AuditLogDetailPage(idParams("nope"))],
		["/audit-logs/changes/[id]", (): Promise<React.JSX.Element> => DataChangeDetailPage(idParams("nope"))],
		["/catalog/categories/[id]", (): Promise<React.JSX.Element> => CategoryDetailPage(idParams("nope"))],
		["/catalog/products/[id]", (): Promise<React.JSX.Element> => ProductDetailPage(idParams("nope"))],
		["/components/kanban-board/tasks/[id]", (): Promise<React.JSX.Element> => KanbanTaskPage(idParams("nope"))],
		["/merchants/[id]", (): Promise<React.JSX.Element> => MerchantDetailPage(idParams("nope"))],
		["/operations/docs-sync/[id]", (): Promise<React.JSX.Element> => DocsSyncRunPage(idParams("nope"))],
		["/operations/load-tests/[id]", (): Promise<React.JSX.Element> => LoadTestPage(idParams("nope"))],
		["/operations/load-tests/compare (one side missing)", (): Promise<React.JSX.Element> => LoadTestComparePage(search(`${LOAD_TEST_COMPARE_PARAMS.left}=${ID}`))],
		[
			"/operations/load-tests/compare (one side malformed)",
			(): Promise<React.JSX.Element> => LoadTestComparePage(search(`${LOAD_TEST_COMPARE_PARAMS.left}=nope&${LOAD_TEST_COMPARE_PARAMS.right}=${ID}`)),
		],
		["/operations/servers/[id]", (): Promise<React.JSX.Element> => ServerPage(idParams("nope"))],
		["/operations/status/[id]", (): Promise<React.JSX.Element> => StatusIncidentPage(idParams("nope"))],
		["/releases/configs/[id]/edit", (): Promise<React.JSX.Element> => EditConfigPage(idParams("nope"))],
		["/releases/configs/[id]", (): Promise<React.JSX.Element> => ConfigPage(idParams("nope"))],
		["/releases/flags/[id]/edit", (): Promise<React.JSX.Element> => EditFlagPage(idParams("nope"))],
		["/releases/flags/[id]", (): Promise<React.JSX.Element> => FlagPage(idParams("nope"))],
		["/rewards/review/[id]", (): Promise<React.JSX.Element> => RewardReviewDetailPage(idParams("nope"))],
		["/webhooks/received/[id]", (): Promise<React.JSX.Element> => ReceivedWebhookPage(idParams("nope"))],
	];

	it.each(MALFORMED)("%s is a 404 for a malformed id, without asking the API", async (_name: string, page: () => Promise<React.JSX.Element>): Promise<void> => {
		await expect(page()).rejects.toThrow("NEXT_NOT_FOUND");
		expect(query).not.toHaveBeenCalled();
	});

	it("/emails/templates previews the template the URL names, or the first one the API lists", async () => {
		query.mockImplementation((input?: object) => Promise.resolve(input === undefined ? templateList(["password-changed", "verification"]) : ENVELOPE));

		render(await EmailTemplatesPage(search("key=password-reset")));
		expect(query).toHaveBeenLastCalledWith({ key: "password-reset" });
		cleanup();

		render(await EmailTemplatesPage(search("")));
		expect(propsOf("EmailPreviewView")).toContain('"initialDetail"');
		expect(query).toHaveBeenLastCalledWith({ key: "password-changed" });
	});

	it("/emails/templates previews nothing while the API lists no templates", async () => {
		query.mockImplementation((input?: object) => Promise.resolve(input === undefined ? templateList([]) : ENVELOPE));

		render(await EmailTemplatesPage(search("")));

		expect(propsOf("EmailPreviewView")).not.toContain('"initialDetail"');
		expect(query).toHaveBeenCalledOnce();
	});
});

describe("PanelLayout", () => {
	it("sends a signed-out visitor to the login page", async () => {
		sessionAnswer = { kind: "signed-out" };

		await expect(PanelLayout({ children: <p>page</p> })).rejects.toThrow("NEXT_REDIRECT /auth/login");
	});

	it("draws the shell with the session's permissions around the page", async () => {
		sessionAnswer = signedIn(false);

		render(await PanelLayout({ children: <p>the page</p> }));

		expect(propsOf("DashboardShell")).toContain('"initialSessionPermissions"');
		expect(screen.getByText("the page")).toBeTruthy();
	});

	it("still draws the shell when the session could not be loaded, without permissions", async () => {
		sessionAnswer = { kind: "unavailable" };

		render(await PanelLayout({ children: <p>the page</p> }));

		expect(propsOf("DashboardShell")).not.toContain('"initialSessionPermissions"');
	});
});

describe("SettingsIndexPage", () => {
	it("sends a signed-out visitor to the login page", async () => {
		sessionAnswer = { kind: "signed-out" };
		await expect(SettingsIndexPage()).rejects.toThrow("NEXT_REDIRECT /auth/login");
	});

	it("sends a visitor whose session could not be loaded to their profile", async () => {
		sessionAnswer = { kind: "unavailable" };
		await expect(SettingsIndexPage()).rejects.toThrow("NEXT_REDIRECT /account/profile");
	});

	it("opens the first settings section the visitor may see", async () => {
		sessionAnswer = signedIn(true);
		await expect(SettingsIndexPage()).rejects.toThrow(/^NEXT_REDIRECT \//u);
	});
});

describe("PanelError", () => {
	it("shows the error and tries again on request", () => {
		const reset = vi.fn<() => void>();
		render(<PanelError error={new Error("The server went away")} reset={reset} />);

		expect(screen.getByText("The server went away")).toBeTruthy();
		screen.getByRole("button", { name: "Try again" }).click();
		expect(reset).toHaveBeenCalledOnce();
	});
});

describe("KanbanLoading", () => {
	it("is a busy placeholder for the board", () => {
		render(<KanbanLoading />);
		expect(screen.getByLabelText("Loading the board").getAttribute("aria-busy")).toBe("true");
	});
});
