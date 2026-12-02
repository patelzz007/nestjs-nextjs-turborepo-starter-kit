// @vitest-environment jsdom
// The received-webhooks log beyond its columns (received-webhooks-table.test.tsx covers those): the provider,
// outcome and signature filters in the URL, each set and cleared on its own; every delivery as a phone card — with
// its event, delivery id and status, or a dash where the provider sent none; and Refresh asking the API again.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { flushUrlUpdates } from "@workspace/client/testing/flush-url-updates";
import { listFilterKey } from "@workspace/client/lib/url-state/list-url-state";
import { ApiPaginatedMetaSchema, ReceivedWebhookSummarySchema, type ReceivedWebhookSummary } from "@workspace/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TABLE_TEXT_DEBOUNCE_MS } from "@/lib/data-table/use-table-text-draft";
import type { UrlListPagingOptions } from "@/lib/data-table/use-url-list-paging";

import ReceivedWebhooksView from "../received-webhooks-table";

interface FilterHandler {
	current: ((filterKey: string, value: string | null) => void) | undefined;
}

const { refetch } = vi.hoisted(() => ({ refetch: vi.fn<() => Promise<void>>() }));
const filterHandler: FilterHandler = { current: undefined };

const META = ApiPaginatedMetaSchema.parse({
	correlationId: "fixture",
	timestamp: 1_790_000_000_000,
	limit: 50,
	total: 2,
	page: 1,
	totalPages: 1,
	nextCursor: null,
	hasNext: false,
	hasPrevious: false,
});

const RECORDED: ReceivedWebhookSummary = ReceivedWebhookSummarySchema.parse({
	id: "0193f3a8-3b1c-7c4e-9d2a-5b6c7d8e9f11",
	provider: "GITHUB",
	providerDeliveryId: "72d3162e-cc78-11e3-81ab-4c9367dc0958",
	eventType: "pull_request",
	verification: "VALID",
	outcome: "RECORDED",
	httpStatus: 200,
	attempts: 1,
	duplicateCount: 0,
	receivedAt: 1_790_000_000_000,
	lastReceivedAt: 1_790_000_000_000,
	completedAt: 1_790_000_000_050,
	correlationId: "req-1",
});
const BARE: ReceivedWebhookSummary = ReceivedWebhookSummarySchema.parse({
	...RECORDED,
	id: "0193f3a8-3b1c-7c4e-9d2a-5b6c7d8e9f12",
	provider: "BILLPLZ",
	providerDeliveryId: null,
	eventType: null,
	verification: "INVALID",
	outcome: "REJECTED",
	httpStatus: null,
});

/** The deliveries the list answers with. */
let rows: readonly ReceivedWebhookSummary[] = [];
/** Whether the list is fetching again in the background (a page is already shown). */
let refetching = false;

function listQuery(): object {
	return { data: { data: rows, meta: META }, isLoading: false, isFetching: refetching, error: null, refetch };
}

vi.mock("@workspace/client/lib/contexts/identity", () => ({ useAuth: (): object => ({ api: { receivedWebhooks: { list: { useQuery: listQuery } } } }) }));
vi.mock("@workspace/client/lib/navigation/use-progress-router", () => ({ useProgressRouter: (): object => ({ push: vi.fn() }) }));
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

function renderView(): void {
	render(<ReceivedWebhooksView />, { wrapper: ClientTestProviders });
}

beforeEach((): void => {
	window.history.replaceState(null, "", "/webhooks/received");
	refetch.mockResolvedValue(undefined);
	rows = [RECORDED, BARE];
	refetching = false;
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
	vi.unstubAllGlobals();
});

describe("ReceivedWebhooksView search", () => {
	it("searches by the typed text once typing pauses, back on the first page", async () => {
		vi.useFakeTimers();
		window.history.replaceState(null, "", "/webhooks/received?page=2");
		renderView();

		fireEvent.change(screen.getByRole("textbox", { name: "Search received webhooks" }), { target: { value: "msg_2bXc" } });
		act((): void => {
			vi.advanceTimersByTime(TABLE_TEXT_DEBOUNCE_MS);
		});
		await flushUrlUpdates();
		vi.useRealTimers();

		expect(window.location.search).toBe("?search=msg_2bXc");
	});

	it("clears a search and every filter that hide every delivery in one press", async () => {
		window.history.replaceState(null, "", `/webhooks/received?search=nothing&${listFilterKey("provider")}=RESEND&${listFilterKey("outcome")}=FAILED`);
		rows = [];
		renderView();

		fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
		await flushUrlUpdates();

		expect(window.location.search).toBe("");
	});

	it("keeps the deliveries shown, marked busy, while it fetches them again", () => {
		refetching = true;
		renderView();

		expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
	});
});

describe("ReceivedWebhooksView", () => {
	it("puts the provider, outcome and signature filters in the URL one at a time, and clears each", async () => {
		renderView();
		const choose = filterHandler.current;
		if (choose === undefined) {
			throw new Error("The table took no filter handler");
		}
		const columns = ["provider", "outcome", "verification"];

		for (const [column, value] of [
			["provider", "CHIP"],
			["outcome", "FAILED"],
			["verification", "INVALID"],
			["eventType", "push"],
		]) {
			act((): void => {
				choose(column ?? "", value ?? null);
			});
			await flushUrlUpdates();
		}
		let params = new URLSearchParams(window.location.search);
		expect(columns.map((column: string): string | null => params.get(listFilterKey(column)))).toEqual(["CHIP", "FAILED", "INVALID"]);

		for (const column of columns) {
			act((): void => {
				choose(column, null);
			});
			await flushUrlUpdates();
		}
		params = new URLSearchParams(window.location.search);
		expect(columns.map((column: string): string | null => params.get(listFilterKey(column)))).toEqual([null, null, null]);
	});

	it("draws each delivery as a card at phone width, with a dash for what the provider did not send", () => {
		vi.stubGlobal("matchMedia", (query: string): object => ({ matches: query.includes("max-width"), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
		renderView();

		expect(screen.getByText("pull_request")).toBeTruthy();
		expect(screen.getByText("72d3162e-cc78-11e3-81ab-4c9367dc0958")).toBeTruthy();
		expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(3);
	});

	it("asks the API again on Refresh", () => {
		renderView();

		fireEvent.click(screen.getByRole("button", { name: "Refresh" }));

		expect(refetch).toHaveBeenCalledOnce();
	});
});
