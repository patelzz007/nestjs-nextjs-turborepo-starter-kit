// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { flushUrlUpdates } from "@workspace/client/testing/flush-url-updates";
import type { AdminMfaRecoveryRequest } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MfaRecoveryQueue } from "@/contexts/identity/components/security/mfa-recovery-queue";
import type { UrlListPagingOptions } from "@/lib/data-table/use-url-list-paging";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";

/** Only the request fields the queue renders. */
interface RecoveryRowStub {
	readonly id: string;
	readonly userId: string;
	readonly userFullName: string;
	readonly userEmail: string;
	readonly status: string;
	readonly requestedAt: number;
}

const { requestsQuery, routerPush, FIRST_ID, SECOND_ID } = vi.hoisted(() => ({
	requestsQuery: vi.fn(),
	routerPush: vi.fn<(href: string) => void>(),
	FIRST_ID: "5a1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a01",
	SECOND_ID: "5a1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a02",
}));

vi.mock("next/navigation", () => ({
	useRouter: (): { readonly push: (href: string) => void } => ({ push: routerPush }),
}));

// The review panel has its own tests; here it only reports which request it shows, and can say it was reviewed.
vi.mock("@/contexts/identity/components/security/mfa-recovery-review-panel", () => ({
	MfaRecoveryReviewPanel: ({ request, onReviewed }: { readonly request: AdminMfaRecoveryRequest; readonly onReviewed: () => void }): React.JSX.Element => (
		<>
			<p>Reviewing {request.userEmail}</p>
			<button type="button" onClick={onReviewed}>
				Mark reviewed
			</button>
		</>
	),
}));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({ api: { auth: { adminMfaRecoveryRequests: { useQuery: requestsQuery } } } }),
}));

/** The filter handler the queue handed its table, so a test can report a change the way the table would. */
const filterHandler: { current: ((filterKey: string, value: string | null) => void) | undefined } = { current: undefined };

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

const PATH = "/users/mfa-recovery";
const ROWS: readonly RecoveryRowStub[] = [
	{ id: FIRST_ID, userId: "u-1", userFullName: "Jane Doe", userEmail: "jane@example.com", status: "PENDING", requestedAt: 1_790_000_000_000 },
	{ id: SECOND_ID, userId: "u-2", userFullName: "Bob Roe", userEmail: "bob@example.com", status: "PENDING", requestedAt: 1_790_000_100_000 },
];

beforeEach((): void => {
	window.history.replaceState(null, "", PATH);
	requestsQuery.mockReturnValue({ data: { data: ROWS }, isLoading: false, isFetching: false, refetch: (): Promise<void> => Promise.resolve() });
});

afterEach((): void => {
	cleanup();
	requestsQuery.mockReset();
	routerPush.mockReset();
	vi.restoreAllMocks();
});

/** A first page of `total` matching requests. */
function pageMeta(total: number): object {
	return {
		correlationId: "corr-mfa",
		timestamp: 1_790_000_000_000,
		page: 1,
		limit: 20,
		total,
		totalPages: 1,
		nextCursor: null,
		hasNext: false,
		hasPrevious: false,
	};
}

describe("MfaRecoveryQueue states", () => {
	it("counts the pending requests while the queue shows only pending ones", () => {
		window.history.replaceState(null, "", `${PATH}?filter[status]=PENDING`);
		requestsQuery.mockReturnValue({ data: { data: ROWS, meta: pageMeta(ROWS.length) }, isLoading: false, isFetching: false, refetch: (): Promise<void> => Promise.resolve() });
		render(<MfaRecoveryQueue />, { wrapper: ClientTestProviders });

		expect(screen.getByText("2 pending")).toBeTruthy();
	});

	it("shows no rows while the queue loads", () => {
		requestsQuery.mockReturnValue({ data: undefined, isLoading: true, isFetching: true, refetch: (): Promise<void> => Promise.resolve() });
		render(<MfaRecoveryQueue />, { wrapper: ClientTestProviders });

		expect(screen.queryByText("Jane Doe")).toBeNull();
	});

	it("clears a linked request that is not in this view", async () => {
		window.history.replaceState(null, "", `${PATH}?requestId=3f2a8c3e-7a53-4f5c-9d0a-0d6a6b8f2c99`);
		render(<MfaRecoveryQueue />, { wrapper: ClientTestProviders });

		fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
		await flushUrlUpdates();

		expect(window.location.search).toBe("");
	});

	it("opens a request's user from its row actions", async () => {
		render(<MfaRecoveryQueue />, { wrapper: ClientTestProviders });
		const [trigger] = screen.getAllByRole("button", { name: "Open recovery request row menu" });
		if (trigger === undefined) {
			throw new Error("no row actions");
		}

		fireEvent.click(trigger);
		fireEvent.click(await screen.findByRole("menuitem", { name: /View user/u }));

		expect(routerPush).toHaveBeenCalledWith("/users/u-1");
	});

	it("ignores a filter change on any column but the status", async () => {
		window.history.replaceState(null, "", `${PATH}?filter[status]=PENDING`);
		render(<MfaRecoveryQueue />, { wrapper: ClientTestProviders });
		const choose = filterHandler.current;
		if (choose === undefined) {
			throw new Error("The table took no filter handler");
		}

		act((): void => {
			choose("userEmail", "jane@example.com");
		});
		await flushUrlUpdates();

		expect(new URLSearchParams(window.location.search).get("filter[status]")).toBe("PENDING");
	});

	it("filters by a status picked in the table, and back to every status", async () => {
		render(<MfaRecoveryQueue />, { wrapper: ClientTestProviders });

		pickStatus(/^Pending/u);
		await flushUrlUpdates();
		expect(new URLSearchParams(window.location.search).get("filter[status]")).toBe("PENDING");

		pickStatus(/^All/u);
		await flushUrlUpdates();
		expect(new URLSearchParams(window.location.search).get("filter[status]")).toBeNull();
	});
});

/** Opens the table's status filter and picks `option` with a real mouse press (Base UI commits only those). */
function pickStatus(option: RegExp): void {
	fireEvent.click(screen.getByRole("combobox", { name: /^Status/u }));
	const item = screen.getByRole("option", { name: option });
	fireEvent.pointerDown(item, { pointerType: "mouse" });
	fireEvent.click(item);
}

describe("MfaRecoveryQueue URL state", () => {
	it("lists every status for a bare URL and reviews nothing until a request is chosen", () => {
		render(<MfaRecoveryQueue />, { wrapper: ClientTestProviders });

		expect(requestsQuery).toHaveBeenLastCalledWith({ page: 1, limit: 20 }, expect.anything());
		expect(screen.queryByText(/^Reviewing /)).toBeNull();
	});

	it("filters by the status the URL names", () => {
		window.history.replaceState(null, "", `${PATH}?filter[status]=PENDING`);
		render(<MfaRecoveryQueue />, { wrapper: ClientTestProviders });

		expect(requestsQuery).toHaveBeenLastCalledWith({ page: 1, limit: 20, filter: { status: { eq: "PENDING" } } }, expect.anything());
	});

	it("never substitutes another request when ?requestId= is not on this page", () => {
		window.history.replaceState(null, "", `${PATH}?requestId=3f2a8c3e-7a53-4f5c-9d0a-0d6a6b8f2c99`);
		render(<MfaRecoveryQueue />, { wrapper: ClientTestProviders });

		expect(screen.queryByText(/^Reviewing /)).toBeNull();
		expect(screen.getByRole("status").textContent).toContain("The linked request is not in this view");
	});

	it("reviews the request named by ?requestId=, and reloads the queue once it is reviewed", () => {
		const refetch = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
		requestsQuery.mockReturnValue({ data: { data: ROWS }, isLoading: false, isFetching: false, refetch });
		window.history.replaceState(null, "", `${PATH}?requestId=${SECOND_ID}`);
		render(<MfaRecoveryQueue />, { wrapper: ClientTestProviders });

		expect(screen.getByText("Reviewing bob@example.com")).toBeDefined();
		fireEvent.click(screen.getByRole("button", { name: "Mark reviewed" }));
		expect(refetch).toHaveBeenCalledTimes(1);
	});

	it("clears the status filter from an empty filtered view", async () => {
		window.history.replaceState(null, "", `${PATH}?filter[status]=DENIED`);
		requestsQuery.mockReturnValue({ data: { data: [], meta: pageMeta(0) }, isLoading: false, isFetching: false, refetch: (): Promise<void> => Promise.resolve() });
		render(<MfaRecoveryQueue />, { wrapper: ClientTestProviders });

		fireEvent.click(screen.getByRole("button", { name: /clear filters/iu }));
		await flushUrlUpdates();
		expect(window.location.search).toBe("");
	});

	it("draws each request as a card at phone width", () => {
		vi.stubGlobal("matchMedia", (query: string): object => ({ matches: query.includes("max-width"), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
		try {
			render(<MfaRecoveryQueue />, { wrapper: ClientTestProviders });
			expect(screen.getAllByText("Requested").length).toBeGreaterThan(0);
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it("pushes a clicked row as the selection and follows it", async () => {
		const pushState = vi.spyOn(window.history, "pushState");
		const view = render(<MfaRecoveryQueue />, { wrapper: ClientTestProviders });

		fireEvent.click(screen.getByText("Bob Roe"));

		await flushUrlUpdates();
		expect(pushState).toHaveBeenCalledTimes(1);
		expect(window.location.search).toBe(`?requestId=${SECOND_ID}`);
		view.rerender(<MfaRecoveryQueue />);
		expect(screen.getByText("Reviewing bob@example.com")).toBeDefined();
	});
});
