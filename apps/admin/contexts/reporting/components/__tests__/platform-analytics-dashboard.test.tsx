// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { flushUrlUpdates } from "@workspace/client/testing/flush-url-updates";
import { apiDownloads, ApiDownloadError, type DownloadedFile } from "@workspace/client/lib/api/download";
import { LIST_SLOT_INDEX, createApiSuccessEnvelopeSchema, AdminAnalyticsDashboardSchema, type AdminAnalyticsDashboard, type Envelope } from "@workspace/shared";
import { toastMessage } from "@workspace/ui/components/toast";
import * as React from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { PlatformAnalyticsDashboard } from "@/contexts/reporting/components/platform-analytics-dashboard";
import { buildAdminDashboard } from "@/testing/analytics-dashboard-fixtures";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";

/** Only the query fields the dashboard reads. */
interface DashboardQueryStub {
	readonly data: Envelope<AdminAnalyticsDashboard> | undefined;
	readonly error: Error | null;
	readonly isFetching: boolean;
	readonly isPlaceholderData: boolean;
	readonly refetch: () => Promise<void>;
}

const mocks = vi.hoisted(() => ({
	dashboardQuery: vi.fn<(input: object, options?: object) => object>(),
	download: vi.fn(),
	saveDownloadedFile: vi.fn(),
	refetch: vi.fn(),
}));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			rewardsAdmin: { analyticsDashboard: { useQuery: mocks.dashboardQuery } },
			download: mocks.download,
			// Tiers off: the dashboard alone; the tier distribution has its own tests.
			tiers: {
				availability: { useQuery: (): object => ({ data: { data: { enabled: false } } }) },
				distribution: { useQuery: (): object => ({ data: undefined, isError: false, refetch: vi.fn() }) },
			},
		},
	}),
}));

vi.mock("@workspace/client/lib/api/download", async (importOriginal) => ({
	...(await importOriginal<typeof import("@workspace/client/lib/api/download")>()),
	saveDownloadedFile: mocks.saveDownloadedFile,
}));

vi.mock("next/navigation", () => ({}));

/** 5 Oct 2026 12:00 UTC — "last 30 days" is 6 Sep – 5 Oct. */
const NOW_MS = Date.UTC(2026, 9, 5, 12);
const DEFAULT_FROM = Date.UTC(2026, 8, 6);
const DEFAULT_TO = Date.UTC(2026, 9, 6);
const DEFAULT_KEY = `${String(DEFAULT_FROM)}|${String(DEFAULT_TO)}|day|`;

const EnvelopeSchema = createApiSuccessEnvelopeSchema(AdminAnalyticsDashboardSchema);

function envelope(dashboard: AdminAnalyticsDashboard): Envelope<AdminAnalyticsDashboard> {
	return EnvelopeSchema.parse({ success: true, data: dashboard, meta: { correlationId: "test", timestamp: NOW_MS } });
}

function queryResult(overrides: Partial<DashboardQueryStub>): DashboardQueryStub {
	return { data: undefined, error: null, isFetching: false, isPlaceholderData: false, refetch: mocks.refetch, ...overrides };
}

function spaced(value: string | null): string {
	return (value ?? "").replace(/\s/g, " ");
}

function renderDashboard(props: Partial<React.ComponentProps<typeof PlatformAnalyticsDashboard>> = {}): void {
	render(<PlatformAnalyticsDashboard nowMs={NOW_MS} {...props} />, { wrapper: ClientTestProviders });
}

function lastQueryInput(): object {
	const call = mocks.dashboardQuery.mock.lastCall;
	if (call === undefined) throw new Error("the dashboard was never queried");
	return call[LIST_SLOT_INDEX.first];
}

/** Opens a labelled filter menu and picks an option (the shared DropdownMenu). */
async function chooseFilter(label: string, option: string): Promise<void> {
	// The range controls are their own `next/dynamic` chunk: wait for it, not just the first render.
	fireEvent.click(await screen.findByRole("button", { name: new RegExp(`^${label} `) }));
	fireEvent.click(await screen.findByRole("menuitemradio", { name: option }));
}

// The range controls are a `next/dynamic` chunk. Its first load is Vite transforming that module tree on
// demand, which takes far longer on a busy CI runner than on a warm laptop. Load it once up front so every
// test's lazy import resolves from the module cache and no assertion depends on machine speed.
beforeAll(async (): Promise<void> => {
	await import("@workspace/client/lib/contexts/reporting/analytics-range-controls");
});

beforeEach((): void => {
	window.history.replaceState(null, "", "/analytics");
	vi.stubGlobal("matchMedia", (query: string): Pick<MediaQueryList, "matches" | "media" | "addEventListener" | "removeEventListener"> => ({
		matches: true,
		media: query,
		addEventListener: (): void => undefined,
		removeEventListener: (): void => undefined,
	}));
	vi.spyOn(toastMessage, "success").mockImplementation(() => "toast");
	vi.spyOn(toastMessage, "error").mockImplementation(() => "toast");
	mocks.refetch.mockResolvedValue(undefined);
});

afterEach((): void => {
	cleanup();
	vi.resetAllMocks();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe("PlatformAnalyticsDashboard", () => {
	it("queries the last 30 UTC days by default and shows every KPI group, chart and breakdown", () => {
		mocks.dashboardQuery.mockReturnValue(queryResult({ data: envelope(buildAdminDashboard()) }));
		renderDashboard();

		expect(lastQueryInput()).toEqual({ from: DEFAULT_FROM, to: DEFAULT_TO, interval: "day" });
		expect(screen.getByRole("heading", { name: "Analytics" })).toBeTruthy();

		const sales = within(screen.getByRole("group", { name: "Sales" }));
		expect(sales.getAllByText((_content, element) => spaced(element?.textContent ?? null) === "RM 10,000.00").length).toBeGreaterThan(0);
		// The direction is words and an icon, never colour alone.
		expect(sales.getByText("+25%").textContent).toBe("Up +25%");
		const rewards = within(screen.getByRole("group", { name: "Rewards" }));
		expect(rewards.getByText("No data in the previous period")).toBeTruthy();
		expect(within(screen.getByRole("group", { name: "Customers" })).getByText("New customers")).toBeTruthy();

		for (const chart of ["Sales over time", "Bills over time", "Claims and redemptions", "New vs returning customers"]) {
			expect(screen.getByRole("table", { name: chart })).toBeTruthy();
		}
		const merchants = within(screen.getByRole("list", { name: "Merchants ranked by sales" })).getAllByRole("listitem");
		expect(spaced(merchants[LIST_SLOT_INDEX.first]?.textContent ?? null)).toContain("Sunrise Café");
		expect(spaced(merchants[LIST_SLOT_INDEX.first]?.textContent ?? null)).toContain("Café · 1,200 bills · avg RM 6.25 · 75% of sales");
		expect(spaced(within(screen.getByRole("list", { name: "Cities ranked by sales" })).getByRole("listitem").textContent)).toContain("Kuala Lumpur");
	});

	it("seeds the query with the server prefetch only for the exact range it answered", async (): Promise<void> => {
		const prefetched = envelope(buildAdminDashboard());
		mocks.dashboardQuery.mockReturnValue(queryResult({ data: prefetched }));
		renderDashboard({ initialDashboard: { stateKey: DEFAULT_KEY, data: prefetched } });

		expect(mocks.dashboardQuery.mock.lastCall?.[LIST_SLOT_INDEX.second]).toMatchObject({ initialData: prefetched });

		await chooseFilter("Date range", "Last month");
		await flushUrlUpdates();

		expect(lastQueryInput()).toEqual({ from: Date.UTC(2026, 8, 1), to: Date.UTC(2026, 9, 1), interval: "day" });
		expect(mocks.dashboardQuery.mock.lastCall?.[LIST_SLOT_INDEX.second]).not.toHaveProperty("initialData");
	});

	it("reads and writes the range in the URL, so a shared link opens the same view", async (): Promise<void> => {
		window.history.replaceState(null, "", "/analytics?range=custom&from=2026-01-01&to=2026-06-30&interval=month");
		mocks.dashboardQuery.mockReturnValue(queryResult({ data: envelope(buildAdminDashboard()) }));
		renderDashboard();

		expect(lastQueryInput()).toEqual({ from: Date.UTC(2026, 0, 1), to: Date.UTC(2026, 6, 1), interval: "month" });
		expect((await screen.findByRole("button", { name: /^Date range / })).textContent).toBe("Custom range");

		await chooseFilter("Group by", "Week");
		await flushUrlUpdates();

		expect(decodeURIComponent(window.location.search)).toBe("?range=custom&from=2026-01-01&to=2026-06-30&interval=week");
		expect(lastQueryInput()).toEqual({ from: Date.UTC(2026, 0, 1), to: Date.UTC(2026, 6, 1), interval: "week" });
	});

	it("exports the range on screen in the chosen format and saves the server's file", async () => {
		const file: DownloadedFile = { blob: new Blob(["%PDF"]), fileName: "analytics_platform_2026-09-06_2026-10-05_day.pdf", contentType: "application/pdf" };
		mocks.dashboardQuery.mockReturnValue(queryResult({ data: envelope(buildAdminDashboard()) }));
		mocks.download.mockResolvedValue(file);
		renderDashboard();

		fireEvent.click(screen.getByRole("button", { name: "Export" }));
		fireEvent.click(await screen.findByRole("menuitem", { name: "PDF" }));

		await waitFor((): void => {
			expect(mocks.saveDownloadedFile).toHaveBeenCalledWith(file);
		});
		expect(mocks.download).toHaveBeenCalledWith(apiDownloads.rewardsAdmin.analyticsExport, { from: DEFAULT_FROM, to: DEFAULT_TO, interval: "day", format: "pdf" });
	});

	it("tells the admin how long to wait when the export limit is reached", async () => {
		mocks.dashboardQuery.mockReturnValue(queryResult({ data: envelope(buildAdminDashboard()) }));
		mocks.download.mockRejectedValue(new ApiDownloadError({ code: "ANALYTICS_EXPORT_RATE_LIMITED", statusCode: 429, message: "Too many exports", retryAfterSeconds: 240 }));
		renderDashboard();

		fireEvent.click(screen.getByRole("button", { name: "Export" }));
		fireEvent.click(await screen.findByRole("menuitem", { name: "CSV" }));

		await waitFor((): void => {
			expect(toastMessage.error).toHaveBeenCalledWith({ title: "Export limit reached", description: "You can start 10 exports every 10 minutes. Try again in 4 minutes." });
		});
		expect(mocks.saveDownloadedFile).not.toHaveBeenCalled();
	});

	it("shows an error with a retry in every chart when the first load fails", () => {
		mocks.dashboardQuery.mockReturnValue(queryResult({ error: new Error("Service unavailable") }));
		renderDashboard();

		const alerts = screen.getAllByRole("alert");
		expect(alerts.length).toBeGreaterThan(0);
		expect(alerts[LIST_SLOT_INDEX.first]?.textContent).toContain("Service unavailable");
		act((): void => {
			fireEvent.click(within(alerts[LIST_SLOT_INDEX.first] ?? document.body).getByRole("button", { name: "Try again" }));
		});
		expect(mocks.refetch).toHaveBeenCalledTimes(1);
	});

	it("draws loading placeholders before the first answer", () => {
		mocks.dashboardQuery.mockReturnValue(queryResult({ isFetching: true }));
		renderDashboard();

		expect(screen.queryAllByRole("alert")).toHaveLength(0);
		expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
	});

	it("dims the last range's figures while the new range loads", () => {
		mocks.dashboardQuery.mockReturnValue(queryResult({ data: envelope(buildAdminDashboard()), isPlaceholderData: true, isFetching: true }));
		renderDashboard();

		expect(document.querySelector(".opacity-60")).not.toBeNull();
	});

	it("shows empty states when the range has no activity", () => {
		const quiet = buildAdminDashboard({ topMerchants: [], byCategory: [], byCity: [], series: [] });
		mocks.dashboardQuery.mockReturnValue(queryResult({ data: envelope(quiet) }));
		renderDashboard();

		expect(screen.getAllByText("No paid bills in this range. Bills appear once merchants' POS systems report them.").length).toBeGreaterThan(0);
		expect(screen.queryByRole("list", { name: "Merchants ranked by sales" })).toBeNull();
	});
});
