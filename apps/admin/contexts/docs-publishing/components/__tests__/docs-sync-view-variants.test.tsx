// @vitest-environment jsdom
// The docs sync page beyond its setup card (docs-sync-view.test.tsx covers that): starting a sync or a full rebuild
// and saying how it went; the latest and latest clean run, or that none has reported; each run's changes in words,
// as a phone card; the status and trigger filters in the URL; a run opened from its row; and the page loading or
// failing.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { SessionAbilityProvider } from "@workspace/client/lib/contexts/authorization";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { flushUrlUpdates } from "@workspace/client/testing/flush-url-updates";
import { listFilterKey } from "@workspace/client/lib/url-state/list-url-state";
import { ApiPaginatedMetaSchema, DocsSyncOverviewSchema, DocsSyncRunSummarySchema, PERMISSION, type DocsSyncOverview, type DocsSyncRunSummary } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { UrlListPagingOptions } from "@/lib/data-table/use-url-list-paging";
import { ROUTES } from "@/lib/routes";

import DocsSyncView from "../docs-sync-view";

interface MutationOptions {
	readonly onSuccess: () => Promise<void>;
	readonly onError: (error: Error) => void;
}

interface FilterHandler {
	current: ((filterKey: string, value: string | null) => void) | undefined;
}

const { started, push, toastSuccess, toastError } = vi.hoisted(() => ({
	started: vi.fn<(input: { readonly full: boolean }) => void>(),
	push: vi.fn<(href: string) => void>(),
	toastSuccess: vi.fn<(message: { readonly title: string; readonly description?: string }) => void>(),
	toastError: vi.fn<(message: { readonly title: string; readonly description?: string }) => void>(),
}));
const filterHandler: FilterHandler = { current: undefined };

/** How the next start ends: started, or refused with this error. */
let outcome: "started" | Error = "started";
let overviewAnswer: { readonly data: { readonly data: DocsSyncOverview } | undefined; readonly error: Error | null };
let runsAnswer: {
	readonly data: { readonly data: readonly DocsSyncRunSummary[]; readonly meta: object } | undefined;
	readonly isLoading: boolean;
	readonly error: Error | null;
};

function overviewQuery(): typeof overviewAnswer {
	return overviewAnswer;
}

/** Whether the runs are fetching again in the background (a page is already shown). */
let refetching = false;

function runsQuery(): typeof runsAnswer & { readonly isFetching: boolean } {
	return { ...runsAnswer, isFetching: refetching };
}

function startMutation(options: MutationOptions): object {
	return {
		isPending: false,
		mutate: (input: { readonly full: boolean }): void => {
			started(input);
			if (outcome === "started") {
				void options.onSuccess();
			} else {
				options.onError(outcome);
			}
		},
	};
}

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			docsPublishing: {
				overview: { useQuery: overviewQuery },
				runs: { useQuery: runsQuery },
				startSync: { useMutation: startMutation },
				revealHandshake: { useMutation: (): object => ({ mutate: vi.fn(), isPending: false }) },
			},
		},
	}),
}));
vi.mock("@workspace/client/lib/navigation/use-progress-router", () => ({ useProgressRouter: (): object => ({ push }) }));
vi.mock("@workspace/ui/components/toast", async (importOriginal) => ({
	...(await importOriginal<typeof import("@workspace/ui/components/toast")>()),
	toastMessage: { success: toastSuccess, error: toastError, info: vi.fn(), warning: vi.fn() },
}));
vi.mock("@/lib/data-table/use-url-list-paging", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/lib/data-table/use-url-list-paging")>();
	return {
		...actual,
		useUrlListPaging: <TData extends object, TField extends string>(
			options: UrlListPagingOptions<TData, TField>,
		): ReturnType<typeof actual.useUrlListPaging<TData, TField>> => {
			filterHandler.current = options.onFilterChange;
			return actual.useUrlListPaging(options);
		},
	};
});

const META = ApiPaginatedMetaSchema.parse({
	correlationId: "fixture",
	timestamp: 1_790_000_000_000,
	limit: 25,
	total: 2,
	page: 1,
	totalPages: 1,
	nextCursor: null,
	hasNext: false,
	hasPrevious: false,
});

function run(fields: Partial<DocsSyncRunSummary>): DocsSyncRunSummary {
	return DocsSyncRunSummarySchema.parse({
		id: "0193f3a8-3b1c-7c4e-9d2a-5b6c7d8e9a01",
		runId: "run-1",
		source: "NOTION",
		trigger: "WEBHOOK",
		status: "SUCCEEDED",
		converterVersion: 1,
		pagesProcessed: 0,
		pagesUnchanged: 185,
		pagesRemoved: 0,
		pagesHeldBack: 0,
		warnings: 0,
		errorSummary: null,
		pullRequestUrl: null,
		commitSha: null,
		startedAt: 1_790_000_000_000,
		finishedAt: 1_790_000_042_000,
		...fields,
	});
}

const QUIET = run({});
const BUSY = run({ id: "0193f3a8-3b1c-7c4e-9d2a-5b6c7d8e9a02", trigger: "MANUAL", status: "PARTIAL", pagesProcessed: 2, pagesRemoved: 1, pagesHeldBack: 1 });

function overview(fields: Partial<DocsSyncOverview> = {}): DocsSyncOverview {
	return DocsSyncOverviewSchema.parse({
		webhookConfigured: true,
		dispatchConfigured: true,
		reportingConfigured: true,
		handshakePending: false,
		latestRun: BUSY,
		latestGoodRun: QUIET,
		...fields,
	});
}

function renderPage(): void {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<SessionAbilityProvider capabilities={[PERMISSION.DOCS_SYNC.CREATE, PERMISSION.DOCS_SYNC.READ]} namespace="platform">
				<DocsSyncView />
			</SessionAbilityProvider>
		</QueryClientProvider>,
		{ wrapper: ClientTestProviders },
	);
}

beforeEach((): void => {
	window.history.replaceState(null, "", "/operations/docs-sync");
	outcome = "started";
	overviewAnswer = { data: { data: overview() }, error: null };
	runsAnswer = { data: { data: [QUIET, BUSY], meta: META }, isLoading: false, error: null };
	refetching = false;
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
	vi.unstubAllGlobals();
});

describe("DocsSyncView actions", () => {
	it("starts a sync and a full rebuild, saying each has started", async () => {
		renderPage();

		fireEvent.click(screen.getByRole("button", { name: "Sync now" }));
		fireEvent.click(screen.getByRole("button", { name: "Rebuild all pages" }));

		expect(started.mock.calls).toEqual([[{ full: false }], [{ full: true }]]);
		await vi.waitFor((): void => {
			expect(toastSuccess).toHaveBeenCalledWith(expect.objectContaining({ title: "Sync started" }));
		});
	});

	it("says why a sync could not start", () => {
		outcome = new ApiError({ message: "busy", error: "DOCS_SYNC_RUNNING", statusCode: 409 });
		renderPage();

		fireEvent.click(screen.getByRole("button", { name: "Sync now" }));

		expect(toastError).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not start the sync" }));
	});

	it("opens a run from its row", () => {
		renderPage();

		fireEvent.click(screen.getByText("2 written · 1 removed · 1 held back"));

		expect(push).toHaveBeenCalledWith(ROUTES.operations.docsSyncRun(BUSY.id));
	});
});

describe("DocsSyncView summary", () => {
	it("says when no sync has reported and none has been clean", () => {
		overviewAnswer = { data: { data: overview({ latestRun: null, latestGoodRun: null }) }, error: null };
		renderPage();

		expect(screen.getByText("No sync has reported yet")).toBeTruthy();
		expect(screen.getByText("None yet")).toBeTruthy();
	});

	it("words each run's changes, as a phone card too", () => {
		vi.stubGlobal("matchMedia", (query: string): object => ({ matches: query.includes("max-width"), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
		renderPage();

		expect(screen.getByText("No changes")).toBeTruthy();
		expect(screen.getByText("2 written · 1 removed · 1 held back")).toBeTruthy();
	});

	it("puts the status and trigger filters in the URL, and clears them", async () => {
		renderPage();
		const choose = filterHandler.current;
		if (choose === undefined) {
			throw new Error("The table took no filter handler");
		}

		for (const [column, value] of [
			["status", "FAILED"],
			["trigger", "NIGHTLY"],
			["source", "NOTION"],
		]) {
			act((): void => {
				choose(column ?? "", value ?? null);
			});
			await flushUrlUpdates();
		}
		let params = new URLSearchParams(window.location.search);
		expect([params.get(listFilterKey("status")), params.get(listFilterKey("trigger"))]).toEqual(["FAILED", "NIGHTLY"]);

		for (const column of ["status", "trigger"]) {
			act((): void => {
				choose(column, null);
			});
			await flushUrlUpdates();
		}
		params = new URLSearchParams(window.location.search);
		expect([params.get(listFilterKey("status")), params.get(listFilterKey("trigger"))]).toEqual([null, null]);
	});

	it("clears the status and trigger filters that hide every run in one press", async () => {
		window.history.replaceState(null, "", `/operations/docs-sync?${listFilterKey("status")}=FAILED&${listFilterKey("trigger")}=NIGHTLY`);
		runsAnswer = { data: { data: [], meta: META }, isLoading: false, error: null };
		renderPage();

		fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
		await flushUrlUpdates();

		expect(window.location.search).toBe("");
	});

	it("keeps the runs shown, marked busy, while it fetches them again", () => {
		refetching = true;
		renderPage();

		expect(screen.getByText("2 written · 1 removed · 1 held back")).toBeTruthy();
		expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
	});

	it("draws a placeholder while the page loads, and says when it could not", () => {
		overviewAnswer = { data: undefined, error: null };
		renderPage();
		expect(screen.queryByRole("heading", { name: "Docs sync" })).toBeNull();
		cleanup();

		overviewAnswer = { data: undefined, error: new Error("down") };
		renderPage();
		expect(screen.getByText(/Failed to load the docs sync/u)).toBeTruthy();
		cleanup();

		overviewAnswer = { data: { data: overview() }, error: null };
		runsAnswer = { data: undefined, isLoading: true, error: new Error("down") };
		renderPage();
		expect(screen.getByText(/Failed to load the docs sync/u)).toBeTruthy();
	});
});
