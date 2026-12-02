// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import type { BroadcastResponse } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MerchantBroadcastDetailPageView } from "@/contexts/notifications/components/merchant-broadcast-detail-page-view";
import { renderWithAuthorization, TEST_ORG_SLUG } from "@/testing/authorization";
import { broadcastFixture } from "@/testing/broadcasts";

interface MutationOptions {
	readonly onSuccess: (response: { readonly data: BroadcastResponse }) => void;
	readonly onError: (error: Error) => void;
}

interface OutcomeState {
	query: object;
	answer: BroadcastResponse | Error;
	isPending: boolean;
}

const state = vi.hoisted((): OutcomeState => ({ query: {}, answer: new Error("unset"), isPending: false }));
/** The broadcast query's refresh rule, as the page hands it to TanStack Query. */
interface QueryOptions {
	readonly refetchInterval: (query: { readonly state: { readonly data: { readonly data: { readonly status: string } } | undefined } }) => number | false;
}

const queryOptions = vi.hoisted(() => vi.fn<(options: QueryOptions) => void>());
const { toastSuccess, toastError, calls } = vi.hoisted(() => ({
	toastSuccess: vi.fn<(message: { readonly title: string; readonly description?: string }) => void>(),
	toastError: vi.fn<(message: { readonly title: string; readonly description?: string }) => void>(),
	calls: vi.fn<(name: string, input: object) => void>(),
}));

function mutation(name: string): (options: MutationOptions) => object {
	return (options: MutationOptions): object => ({
		isPending: state.isPending,
		mutate: (input: object): void => {
			calls(name, input);
			if (state.answer instanceof Error) {
				options.onError(state.answer);
			} else {
				options.onSuccess({ data: state.answer });
			}
		},
	});
}

vi.mock("@workspace/ui/components/toast", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@workspace/ui/components/toast")>();
	return { ...actual, toastMessage: { ...actual.toastMessage, success: toastSuccess, error: toastError } };
});
vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			tenantNotifications: {
				broadcast: {
					useQuery: (_input: object, options: QueryOptions): object => {
						queryOptions(options);
						return state.query;
					},
				},
				scheduleBroadcast: { useMutation: mutation("schedule") },
				cancelBroadcast: { useMutation: mutation("cancel") },
			},
		},
	}),
}));

function showBroadcast(broadcast: BroadcastResponse): void {
	state.query = { data: { data: broadcast }, isError: false, error: null };
}

function renderPage(): void {
	renderWithAuthorization(<MerchantBroadcastDetailPageView tenantSlug={TEST_ORG_SLUG} broadcastId={broadcastFixture().id} />, { role: "OWNER" });
}

beforeEach((): void => {
	showBroadcast(broadcastFixture());
	state.answer = broadcastFixture({ status: "SCHEDULED" });
	state.isPending = false;
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("MerchantBroadcastDetailPageView: loading and failure", () => {
	it("shows a placeholder until the broadcast arrives", () => {
		state.query = { data: undefined, isError: false, error: null };
		renderPage();

		expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
	});

	it("explains a broadcast that could not be loaded", () => {
		state.query = { data: undefined, isError: true, error: new ApiError({ message: "Not found", error: "NOT_FOUND", statusCode: 404 }) };
		renderPage();

		expect(screen.getByRole("heading", { name: "This broadcast can't be opened here" })).toBeTruthy();
	});
});

describe("MerchantBroadcastDetailPageView: sending and cancelling", () => {
	it("says a sent draft is scheduled, or went for approval", () => {
		renderPage();
		fireEvent.click(screen.getByRole("button", { name: "Send" }));
		expect(toastSuccess).toHaveBeenLastCalledWith({ title: "Broadcast scheduled", description: "Its results fill in here as it goes out." });

		state.answer = broadcastFixture({ status: "PENDING_APPROVAL" });
		fireEvent.click(screen.getByRole("button", { name: "Send" }));
		expect(toastSuccess).toHaveBeenLastCalledWith({ title: "Sent for approval", description: "Its results fill in here as it goes out." });
	});

	it("schedules a draft that names a send time", () => {
		showBroadcast(broadcastFixture({ sendAt: broadcastFixture().createdAt }));
		renderPage();

		fireEvent.click(screen.getByRole("button", { name: "Schedule" }));

		expect(calls).toHaveBeenCalledWith("schedule", { tenantSlug: TEST_ORG_SLUG, broadcastId: broadcastFixture().id });
	});

	it("says why a broadcast could not be sent", () => {
		state.answer = new ApiError({ message: "Weekly limit reached", error: "BROADCAST_LIMIT", statusCode: 429 });
		renderPage();

		fireEvent.click(screen.getByRole("button", { name: "Send" }));

		expect(toastError).toHaveBeenCalledWith(expect.objectContaining({ title: "Broadcast not sent" }));
	});

	it("cancels a scheduled broadcast, and says why when it cannot", () => {
		showBroadcast(broadcastFixture({ status: "SCHEDULED" }));
		state.answer = broadcastFixture({ status: "CANCELLED" });
		renderPage();

		fireEvent.click(screen.getByRole("button", { name: "Cancel broadcast" }));
		expect(toastSuccess).toHaveBeenCalledWith({ title: "Broadcast cancelled", description: "No one else receives it." });

		state.answer = new ApiError({ message: "Internal", error: "INTERNAL", statusCode: 500 });
		fireEvent.click(screen.getByRole("button", { name: "Cancel broadcast" }));
		expect(toastError).toHaveBeenCalledWith({ title: "Broadcast not cancelled", description: "Check your connection and try again." });
	});

	it("locks both actions while one runs", () => {
		state.isPending = true;
		renderPage();

		expect(screen.getByRole("button", { name: "Send" }).hasAttribute("disabled")).toBe(true);
	});
});

describe("MerchantBroadcastDetailPageView: keeping up with a broadcast on its way", () => {
	it("re-reads a scheduled or sending broadcast every ten seconds, and nothing else", () => {
		renderPage();
		const [options] = queryOptions.mock.lastCall ?? [];
		const every = (status: string | undefined): number | false =>
			options?.refetchInterval({ state: { data: status === undefined ? undefined : { data: { status } } } }) ?? false;

		expect(every("SENDING")).toBe(10_000);
		expect(every("SCHEDULED")).toBe(10_000);
		expect(every("SENT")).toBe(false);
		expect(every(undefined)).toBe(false);
	});
});

describe("MerchantBroadcastDetailPageView: details", () => {
	it("names a platform-wide audience as platform users", () => {
		showBroadcast(broadcastFixture({ audience: { kind: "platform-users", surfaces: ["CUSTOMER"], signedUpAfter: null, tenantStates: null } }));
		renderPage();

		expect(screen.getByText("Platform users")).toBeTruthy();
	});

	it("says the reach once counted, the open reports, and a pause without a stated reason", () => {
		showBroadcast(broadcastFixture({ status: "PAUSED", pauseReason: null, audienceCount: 214, openReports: 3 }));
		renderPage();

		expect(screen.getByText("214 customers")).toBeTruthy();
		expect(screen.getByText("3 open")).toBeTruthy();
		expect(screen.getByText("Several customers reported it. Our team is looking at it.")).toBeTruthy();
	});

	it("shows a dash for opens a channel does not track", () => {
		showBroadcast(
			broadcastFixture({
				status: "SENT",
				results: [{ channel: "EMAIL", targeted: 10, delivered: 9, failed: 1, suppressed: [], engaged: null }],
			}),
		);
		renderPage();

		expect(screen.getByText("—")).toBeTruthy();
	});
});
