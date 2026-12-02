// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { resolveAuthErrorMessage } from "@workspace/client/lib/api/error-messages";
import { apiRouter } from "@workspace/client/lib/api/endpoints";
import { epochMs, type TenantLifecycleResponse, type TenantRewardMembershipResponse } from "@workspace/shared";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TenantLifecycleScreen } from "../tenant-lifecycle-screen";

interface MutationOptions {
	readonly onSuccess: () => Promise<void>;
	readonly onError: (error: Error) => void;
}

interface ScreenState {
	query: object;
	outcome: "ok" | Error;
	settled: Promise<void>;
}

const state = vi.hoisted((): ScreenState => ({ query: {}, outcome: "ok", settled: Promise.resolve() }));
const calls = vi.hoisted(() => vi.fn<(name: string, input: object) => void>());

function mutation(name: string): (options: MutationOptions) => object {
	return (options: MutationOptions): object => ({
		isPending: false,
		mutate: (input: object): void => {
			calls(name, input);
			if (state.outcome === "ok") {
				state.settled = options.onSuccess();
			} else {
				options.onError(state.outcome);
			}
		},
	});
}

vi.mock("next/navigation", () => ({ useRouter: (): object => ({ push: vi.fn() }) }));
vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			tenants: {
				lifecycle: { useQuery: (): object => state.query },
				submitAppeal: { useMutation: mutation("appeal") },
				reactivate: { useMutation: mutation("reactivate") },
				leaveTenant: { useMutation: (): object => ({ mutate: vi.fn(), isPending: false }) },
			},
		},
	}),
}));

const TENANT_ID = "7f5f0f0e-7a53-4f5c-9d0a-0d6a6b8f2c11";
const OWNER = (lifecycleState: TenantRewardMembershipResponse["lifecycleState"]): TenantRewardMembershipResponse => ({
	tenantId: TENANT_ID,
	tenantSlug: "harbour",
	displayName: "Harbour Noodle House",
	role: "OWNER",
	kybStatus: "APPROVED",
	lifecycleState,
});

function lifecycle(overrides: Partial<TenantLifecycleResponse>): TenantLifecycleResponse {
	return { tenantId: TENANT_ID, lifecycleState: "SUSPENDED", deletionGraceEndsAt: null, suspension: null, ban: null, appeals: [], ...overrides };
}

let queryClient: QueryClient;

function renderScreen(member: TenantRewardMembershipResponse): void {
	queryClient = new QueryClient();
	render(
		<QueryClientProvider client={queryClient}>
			<TenantLifecycleScreen membership={member} />
		</QueryClientProvider>,
		{ wrapper: UiKitTestProviders },
	);
}

async function press(name: string): Promise<void> {
	await act(async (): Promise<void> => {
		fireEvent.click(screen.getByRole("button", { name }));
		await state.settled;
	});
}

const REFUSED = new ApiError({ message: "Already appealed", error: "CONFLICT", statusCode: 409 });

beforeEach((): void => {
	state.query = { data: { data: lifecycle({}) }, isError: false, error: null };
	state.outcome = "ok";
	state.settled = Promise.resolve();
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("TenantLifecycleScreen: outcomes", () => {
	it("sends an appeal, clears it and refreshes the tenant's state and the store list", async () => {
		renderScreen(OWNER("SUSPENDED"));
		const invalidate = vi.spyOn(queryClient, "invalidateQueries");

		fireEvent.change(screen.getByLabelText("Appeal the suspension"), { target: { value: "We refunded every order" } });
		await press("Send appeal");

		expect(calls).toHaveBeenCalledWith("appeal", { tenantSlug: "harbour", message: "We refunded every order" });
		expect(screen.getByLabelText("Appeal the suspension")).toHaveProperty("value", "");
		expect(invalidate).toHaveBeenCalledWith({ queryKey: apiRouter.tenants.lifecycle.scopeKey({ tenantSlug: "harbour" }) });
		expect(invalidate).toHaveBeenCalledWith({ queryKey: apiRouter.tenants.membershipsBootstrap.scopeKey(undefined) });
	});

	it("shows why an appeal was refused", async () => {
		state.outcome = REFUSED;
		renderScreen(OWNER("SUSPENDED"));

		fireEvent.change(screen.getByLabelText("Appeal the suspension"), { target: { value: "Please" } });
		await press("Send appeal");

		expect(screen.getByRole("alert").textContent).toBe(resolveAuthErrorMessage(REFUSED));
	});

	it("cancels a pending deletion and refreshes, or says why it could not", async () => {
		state.query = { data: { data: lifecycle({ lifecycleState: "PENDING_DELETION" }) }, isError: false, error: null };
		renderScreen(OWNER("PENDING_DELETION"));

		expect(screen.getByText("The owner asked for this tenant to be deleted.")).toBeTruthy();
		await press("Cancel the deletion");
		expect(calls).toHaveBeenCalledWith("reactivate", { tenantSlug: "harbour" });

		state.outcome = REFUSED;
		await press("Cancel the deletion");
		expect(screen.getByRole("alert").textContent).toBe(resolveAuthErrorMessage(REFUSED));
	});

	it("says until when a deletion can still be cancelled", () => {
		state.query = { data: { data: lifecycle({ lifecycleState: "PENDING_DELETION", deletionGraceEndsAt: epochMs(1_800_000_000_000) }) }, isError: false, error: null };
		renderScreen(OWNER("PENDING_DELETION"));

		expect(screen.getByText(/^The owner asked for this tenant to be deleted\. It can be reactivated until /u)).toBeTruthy();
	});
});

describe("TenantLifecycleScreen: before the state arrives", () => {
	it("shows why the state could not be read", () => {
		state.query = { data: undefined, isError: true, error: REFUSED };
		renderScreen(OWNER("SUSPENDED"));

		expect(screen.getByRole("alert").textContent).toBe(resolveAuthErrorMessage(REFUSED));
	});

	it("shows the loading state while it is read", () => {
		state.query = { data: undefined, isError: false, error: null };
		renderScreen(OWNER("SUSPENDED"));

		expect(screen.queryByRole("alert")).toBeNull();
		expect(screen.queryByRole("button")).toBeNull();
	});
});
