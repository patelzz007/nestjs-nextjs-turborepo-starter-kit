// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { sidebarOpenCookieName } from "@workspace/client/lib/features/sidebar/open-cookie";
import type { Envelope, RewardResponse, TierAvailability } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ServerUser } from "@/contexts/identity/lib/server";
import type { DashboardBrowseViewProps } from "@/contexts/rewards/components/browse/view";
import type { RewardDetailViewProps } from "@/contexts/rewards/components/detail/view";
import { REWARDS_BROWSE_URL_STATE, toRewardsBrowseListQuery } from "@/contexts/rewards/url-state/rewards-browse";
import { WEB_SIDEBAR_STORAGE_KEY } from "@/lib/navigation/sidebar-menu";
import { rewardDetailPath, ROUTE_PREFIXES, ROUTES } from "@/lib/routes";
import { TEST_RESPONSE_META, testEnvelope } from "@/testing/envelope";
import { buildRewardResponse } from "@/testing/reward";

import PublicRewardDetailPage from "../../rewards/[rewardId]/page";
import DashboardAccountPage from "../account/page";
import DashboardLayout from "../layout";
import DashboardNotificationSettingsLoading from "../notifications/settings/loading";
import DashboardNotificationSettingsPage from "../notifications/settings/page";
import DashboardBrowsePage from "../page";
import DashboardRewardDetailPage from "../rewards/[rewardId]/page";

type ListQuery = ReturnType<typeof toRewardsBrowseListQuery>;
type RewardsPage = Envelope<RewardResponse[]>;

/** What the shell receives from the layout. */
interface ShellProps {
	readonly initialUser: ServerUser | null;
	readonly initialSidebarOpen: boolean | undefined;
	readonly children: React.ReactNode;
}

const { guardWebPage, readTierAvailability, listQuery, loadRewardDetail, getServerUser, jar, browseView, detailView, shell, tailLabel, gatedFeature } = vi.hoisted(() => ({
	guardWebPage: vi.fn<(returnPath: string) => Promise<void>>(),
	readTierAvailability: vi.fn<() => Promise<TierAvailability | undefined>>(),
	listQuery: vi.fn<(input: ListQuery) => Promise<RewardsPage>>(),
	loadRewardDetail: vi.fn<(rewardId: string) => Promise<Envelope<RewardResponse>>>(),
	getServerUser: vi.fn<() => Promise<ServerUser | null>>(),
	jar: new Map<string, string>(),
	browseView: vi.fn<(props: DashboardBrowseViewProps) => void>(),
	detailView: vi.fn<(props: RewardDetailViewProps) => void>(),
	shell: vi.fn<(props: ShellProps) => void>(),
	tailLabel: vi.fn<(label: string) => void>(),
	gatedFeature: vi.fn<(feature: string) => void>(),
}));

vi.mock("@/contexts/identity/lib/page-guard", () => ({ guardWebPage }));
vi.mock("@/contexts/tiers/lib/server-tier-availability", () => ({ readTierAvailability }));
vi.mock("@/lib/web-server-api", () => ({ createWebServerCaller: (): object => ({ rewards: { list: { query: listQuery } } }) }));
vi.mock("@/contexts/rewards/lib/reward-detail-server", () => ({ loadRewardDetail }));
vi.mock("@/contexts/identity/lib/server", () => ({ getServerUser }));
vi.mock("next/headers", () => ({
	cookies: (): Promise<object> =>
		Promise.resolve({ get: (name: string): { readonly value: string } | undefined => (jar.has(name) ? { value: jar.get(name) ?? "" } : undefined) }),
}));
// Every client view, the shell and the gate are probes: this suite checks what each server page hands them.
vi.mock("@/contexts/rewards/components/browse/view", () => ({
	DashboardBrowseView: (props: DashboardBrowseViewProps): React.JSX.Element => {
		browseView(props);
		return <p>browse view</p>;
	},
}));
vi.mock("@/contexts/rewards/components/detail/view", () => ({
	RewardDetailView: (props: RewardDetailViewProps): React.JSX.Element => {
		detailView(props);
		return <p>detail view</p>;
	},
}));
vi.mock("@/components/dashboard/shared/shell", () => ({
	DashboardShell: (props: ShellProps): React.JSX.Element => {
		shell(props);
		return <div>{props.children}</div>;
	},
}));
vi.mock("@/components/breadcrumb-tail-label", () => ({
	WebBreadcrumbTailLabel: ({ label }: { readonly label: string }): null => {
		tailLabel(label);
		return null;
	},
}));
vi.mock("@/contexts/rewards/components/detail/public-reward-detail-frame", () => ({
	PublicRewardDetailFrame: ({ children }: { readonly children: React.ReactNode }): React.JSX.Element => <section aria-label="public frame">{children}</section>,
}));
vi.mock("@/contexts/identity/components/access-gate", () => ({
	AccessGate: ({ feature, children }: { readonly feature: string; readonly children: React.ReactNode }): React.JSX.Element => {
		gatedFeature(feature);
		return <>{children}</>;
	},
}));
vi.mock("@/components/dashboard/shared/settings-view", () => ({ DashboardSettingsView: (): React.JSX.Element => <p>settings view</p> }));
vi.mock("@workspace/client/lib/features/notifications/notification-settings", () => ({ NotificationSettings: (): React.JSX.Element => <p>notification settings</p> }));
vi.mock("@workspace/client/lib/features/notifications/notifications-inbox-skeleton", () => ({
	NotificationsInboxSkeleton: (): React.JSX.Element => <p>inbox skeleton</p>,
}));

const REWARD = buildRewardResponse({ title: "Free coffee" });
const REWARD_ENVELOPE = testEnvelope(REWARD, TEST_RESPONSE_META);
const TIERS_ON: TierAvailability = { enabled: true, viewerTier: "GOLD" };

function lastProps<Props>(probe: { readonly mock: { readonly lastCall: [Props] | undefined } }): Props {
	const [props] = probe.mock.lastCall ?? [];
	if (props === undefined) {
		throw new Error("the probe was not rendered");
	}
	return props;
}

beforeEach((): void => {
	guardWebPage.mockResolvedValue(undefined);
	readTierAvailability.mockResolvedValue({ enabled: false });
	loadRewardDetail.mockResolvedValue(REWARD_ENVELOPE);
	getServerUser.mockResolvedValue(null);
});

afterEach((): void => {
	cleanup();
	jar.clear();
	vi.resetAllMocks();
});

describe("DashboardBrowsePage (server)", () => {
	it("guards the page and prefetches exactly the catalog page the URL asks for", async () => {
		const page = testEnvelope([REWARD], TEST_RESPONSE_META);
		listQuery.mockResolvedValue(page);
		const query = { search: "coffee" };
		const urlState = REWARDS_BROWSE_URL_STATE.parse(query);

		render(await DashboardBrowsePage({ searchParams: Promise.resolve(query) }));

		expect(guardWebPage).toHaveBeenCalledWith(ROUTES.dashboard.browse);
		expect(listQuery).toHaveBeenCalledWith(toRewardsBrowseListQuery(urlState, false));
		expect(lastProps(browseView)).toEqual({ initialPage: { stateKey: REWARDS_BROWSE_URL_STATE.serialize(urlState), data: page }, tierAvailability: { enabled: false } });
	});

	it("lists locked rewards too while tiers are on", async () => {
		readTierAvailability.mockResolvedValue(TIERS_ON);
		listQuery.mockResolvedValue(testEnvelope([REWARD], TEST_RESPONSE_META));

		render(await DashboardBrowsePage({ searchParams: Promise.resolve({}) }));

		expect(listQuery).toHaveBeenCalledWith(toRewardsBrowseListQuery(REWARDS_BROWSE_URL_STATE.defaults, true));
		expect(lastProps(browseView).tierAvailability).toEqual(TIERS_ON);
	});

	it("leaves a catalog the server could not read for the client to fetch", async () => {
		listQuery.mockRejectedValue(new Error("api down"));
		readTierAvailability.mockResolvedValue(undefined);

		render(await DashboardBrowsePage({ searchParams: Promise.resolve({}) }));

		expect(listQuery).toHaveBeenCalledWith(toRewardsBrowseListQuery(REWARDS_BROWSE_URL_STATE.defaults, false));
		expect(lastProps(browseView)).toEqual({ initialPage: undefined, tierAvailability: undefined });
	});
});

describe("DashboardLayout (server)", () => {
	it("hands the shell the member the access token names and the sidebar's remembered state", async () => {
		const user: ServerUser = { name: "Ada Lovelace", email: "ada@example.com" };
		getServerUser.mockResolvedValue(user);
		jar.set(sidebarOpenCookieName(WEB_SIDEBAR_STORAGE_KEY), "false");

		render(await DashboardLayout({ children: <p>page</p> }));

		expect(lastProps(shell)).toMatchObject({ initialUser: user, initialSidebarOpen: false });
		expect(screen.getByText("page")).toBeTruthy();
	});

	it("leaves the sidebar at its default without a valid cookie", async () => {
		jar.set(sidebarOpenCookieName(WEB_SIDEBAR_STORAGE_KEY), "maybe");

		render(await DashboardLayout({ children: <p>page</p> }));

		expect(lastProps(shell)).toMatchObject({ initialUser: null, initialSidebarOpen: undefined });
	});
});

describe("reward detail pages (server)", () => {
	it("guards the signed-in detail, names the breadcrumb after the reward and hands the view its first paint", async () => {
		readTierAvailability.mockResolvedValue(TIERS_ON);

		render(await DashboardRewardDetailPage({ params: Promise.resolve({ rewardId: REWARD.id }) }));

		expect(guardWebPage).toHaveBeenCalledWith(rewardDetailPath(REWARD.id));
		expect(loadRewardDetail).toHaveBeenCalledWith(REWARD.id);
		expect(tailLabel).toHaveBeenCalledWith("Free coffee");
		expect(lastProps(detailView)).toEqual({ rewardId: REWARD.id, initialReward: REWARD_ENVELOPE, tierAvailability: TIERS_ON });
	});

	it("shows the public detail in its own frame, linking onward to public pages, without a guard", async () => {
		render(await PublicRewardDetailPage({ params: Promise.resolve({ rewardId: REWARD.id }) }));

		expect(guardWebPage).not.toHaveBeenCalled();
		expect(screen.getByRole("region", { name: "public frame" }).textContent).toBe("detail view");
		expect(lastProps(detailView)).toEqual({
			rewardId: REWARD.id,
			initialReward: REWARD_ENVELOPE,
			detailPathPrefix: ROUTE_PREFIXES.publicRewards,
			tierAvailability: { enabled: false },
		});
	});
});

describe("settings pages (server)", () => {
	it("guards the account page and gates its settings", async () => {
		render(await DashboardAccountPage());

		expect(guardWebPage).toHaveBeenCalledWith(ROUTES.dashboard.account);
		expect(gatedFeature).toHaveBeenCalledWith("your account settings");
		expect(screen.getByText("settings view")).toBeTruthy();
	});

	it("guards the notification settings page and gates them", async () => {
		render(await DashboardNotificationSettingsPage());

		expect(guardWebPage).toHaveBeenCalledWith(ROUTES.dashboard.notificationSettings);
		expect(gatedFeature).toHaveBeenCalledWith("your notification settings");
		expect(screen.getByText("notification settings")).toBeTruthy();
	});

	it("shows the inbox skeleton while the notification settings load", () => {
		render(<DashboardNotificationSettingsLoading />);

		expect(screen.getByText("inbox skeleton")).toBeTruthy();
	});
});
