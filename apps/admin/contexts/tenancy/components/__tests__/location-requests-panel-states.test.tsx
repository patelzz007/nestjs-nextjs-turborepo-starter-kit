// @vitest-environment jsdom
// The store location request queue's remaining states: the count says "request" for one and admits when it shows
// only the oldest page, a request with no address, no city or a phone says so, an out-of-view link can be cleared,
// and a failed review says why.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { flushUrlUpdates } from "@workspace/client/testing/flush-url-updates";
import { SessionAbilityProvider } from "@workspace/client/lib/contexts/authorization";
import { epochMs, PERMISSION, type ApiPaginatedMeta } from "@workspace/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import LocationRequestsPanel from "../location-requests-panel";

/** Only the request fields the panel renders. */
interface LocationRequestStub {
	readonly id: string;
	readonly tenantId: string;
	readonly tenantDisplayName: string;
	readonly name: string;
	readonly code: string;
	readonly addressText: string | null;
	readonly city: string | null;
	readonly contactPhone: string | null;
}

/** The queue the stubbed list answers with, and the server's count of every pending request. */
interface QueueState {
	requests: readonly LocationRequestStub[];
	total: number;
}

/** The failure handler the panel registered on its review mutation. */
interface FailureProbe {
	onError: ((error: Error) => void) | undefined;
}

const queue = vi.hoisted((): QueueState => ({ requests: [], total: 0 }));
const failure = vi.hoisted((): FailureProbe => ({ onError: undefined }));
const { toastFailure } = vi.hoisted(() => ({ toastFailure: vi.fn<(title: string, error: Error) => void>() }));

const REQUEST_ID = "3f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a01";
const MISSING_ID = "3f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a99";

const BARE_REQUEST: LocationRequestStub = {
	id: REQUEST_ID,
	tenantId: "org-1",
	tenantDisplayName: "Sunrise Café",
	name: "Bangsar outlet",
	code: "SUN-02",
	addressText: null,
	city: null,
	contactPhone: "+60 12-345 6789",
};

vi.mock("@/lib/api/mutation-error", () => ({ toastMutationError: toastFailure }));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			rewardsAdmin: {
				listLocationRequests: {
					useQuery: (): object => {
						const meta: ApiPaginatedMeta = {
							correlationId: "corr-store-requests",
							timestamp: epochMs(1_786_428_000_000),
							limit: 20,
							total: queue.total,
							page: 1,
							totalPages: 1,
							nextCursor: null,
							hasNext: false,
							hasPrevious: false,
						};
						return { data: { data: queue.requests, meta }, isLoading: false };
					},
				},
				reviewLocation: {
					useMutation: ({ onError }: { readonly onError: (error: Error) => void }): object => {
						failure.onError = onError;
						return { mutate: vi.fn(), isPending: false };
					},
				},
			},
		},
	}),
}));

const PATH = "/merchants/store-requests";

function renderPanel(): void {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<SessionAbilityProvider capabilities={[PERMISSION.MERCHANT_ORG.LIST]} namespace="platform">
				<LocationRequestsPanel />
			</SessionAbilityProvider>
		</QueryClientProvider>,
		{ wrapper: ClientTestProviders },
	);
}

beforeEach((): void => {
	window.history.replaceState(null, "", PATH);
	queue.requests = [BARE_REQUEST];
	queue.total = 1;
	failure.onError = undefined;
});

afterEach((): void => {
	cleanup();
	toastFailure.mockReset();
});

describe("LocationRequestsPanel queue count", () => {
	it("says 'request' for one", () => {
		renderPanel();
		expect(screen.getByText(/^1 request awaiting review$/u)).toBeTruthy();
	});

	it("says when the queue is empty", () => {
		queue.requests = [];
		queue.total = 0;
		renderPanel();

		expect(screen.getByText("No pending store requests.")).toBeTruthy();
	});

	it("admits when it shows only the oldest page of a longer queue", () => {
		queue.total = 7;
		renderPanel();
		expect(screen.getByText("7 requests awaiting review — showing the oldest 1")).toBeTruthy();
	});
});

describe("LocationRequestsPanel request details", () => {
	it("says when a request has no address or city, and shows its phone", () => {
		window.history.replaceState(null, "", `${PATH}?requestId=${REQUEST_ID}`);
		renderPanel();

		expect(screen.getByText("No address provided")).toBeTruthy();
		expect(screen.getByText("City: Not set")).toBeTruthy();
		expect(screen.getByText("Phone: +60 12-345 6789")).toBeTruthy();
	});
});

describe("LocationRequestsPanel out-of-view link", () => {
	it("clears a linked request that is no longer in the queue", async () => {
		window.history.replaceState(null, "", `${PATH}?requestId=${MISSING_ID}`);
		renderPanel();

		fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
		await flushUrlUpdates();

		expect(window.location.search).toBe("");
	});
});

describe("LocationRequestsPanel review failure", () => {
	it("says why a store request was not updated", () => {
		renderPanel();
		const error = new Error("Conflict");

		act((): void => {
			failure.onError?.(error);
		});

		expect(toastFailure).toHaveBeenCalledWith("Could not update the store request", error);
	});
});
