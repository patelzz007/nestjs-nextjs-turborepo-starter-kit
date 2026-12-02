// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { epochMs, type MembershipRole, type SupportAccessGrantDetail } from "@workspace/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SupportAccessApprovalsCard } from "../support-access-approvals-card";

const TENANT_ID = "7f5f0f0e-7a53-4f5c-9d0a-0d6a6b8f2c11";

/** What the card hands `approve.useMutation`, so a test can play the API's answer. */
interface ApproveCallbacks {
	readonly onSuccess: () => Promise<void>;
	readonly onError: (caught: Error) => void;
}

const { roleHolder, grantsHolder, approve, listQuery, approveCallbacks } = vi.hoisted(() => {
	const role: { current: MembershipRole | undefined } = { current: undefined };
	const grants: { current: readonly SupportAccessGrantDetail[] | undefined } = { current: [] };
	const callbacks: { current: ApproveCallbacks | undefined } = { current: undefined };
	return {
		roleHolder: role,
		grantsHolder: grants,
		approveCallbacks: callbacks,
		approve: vi.fn<(input: object) => void>(),
		listQuery: vi.fn<(input: object, options: object) => void>(),
	};
});

vi.mock("@/features/tenant-context/facade", () => ({
	useActiveMembership: (): object => ({ membership: roleHolder.current === undefined ? undefined : { role: roleHolder.current }, isLoading: false }),
}));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			supportAccess: {
				tenantList: {
					useQuery: (input: object, options: object): object => {
						listQuery(input, options);
						return { data: grantsHolder.current === undefined ? undefined : { data: grantsHolder.current } };
					},
				},
				approve: {
					useMutation: (callbacks: ApproveCallbacks): object => {
						approveCallbacks.current = callbacks;
						return { mutate: approve, isPending: false };
					},
				},
			},
		},
	}),
}));

function grant(status: SupportAccessGrantDetail["status"], id: string): SupportAccessGrantDetail {
	return {
		id,
		tenantId: TENANT_ID,
		mode: "READ_ONLY",
		status,
		expiresAt: epochMs(1_792_368_000_000),
		createdAt: epochMs(1_792_368_000_000),
		tenant: { id: TENANT_ID, slug: "acme-coffee", displayName: "Acme Coffee" },
		supportUser: { id: "0199a1b2-0000-7000-8000-0000000000c1", fullName: "Sam Support", email: "sam@example.com" },
		approvedBy: null,
		reason: "Investigating a failed redemption",
		ticketRef: "SUP-7",
		revokedAt: null,
	};
}

function renderAs(role: MembershipRole | undefined): void {
	roleHolder.current = role;
	render(
		<QueryClientProvider client={new QueryClient()}>
			<SupportAccessApprovalsCard tenantSlug="acme-coffee" />
		</QueryClientProvider>,
	);
}

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});

describe("SupportAccessApprovalsCard", () => {
	it("lets the owner approve a waiting request, and lists only waiting ones", () => {
		grantsHolder.current = [grant("PENDING_TENANT_APPROVAL", "0199a1b2-0000-7000-8000-0000000000a1"), grant("ACTIVE", "0199a1b2-0000-7000-8000-0000000000a2")];
		renderAs("OWNER");

		expect(screen.getAllByRole("button", { name: "Approve access" })).toHaveLength(1);
		fireEvent.click(screen.getByRole("button", { name: "Approve access" }));

		expect(approve).toHaveBeenCalledWith({ grantId: "0199a1b2-0000-7000-8000-0000000000a1" });
		expect(screen.getByText(/Ticket SUP-7/)).toBeDefined();
	});

	it("says nothing is waiting before the list arrives", () => {
		grantsHolder.current = undefined;
		renderAs("OWNER");

		expect(screen.getByText("No requests are waiting for you.")).toBeTruthy();
	});

	it("names an unknown support agent generically, and a read-write request without a ticket as such", () => {
		grantsHolder.current = [{ ...grant("PENDING_TENANT_APPROVAL", "0199a1b2-0000-7000-8000-0000000000a3"), supportUser: null, mode: "WRITE_ELEVATED", ticketRef: null }];
		renderAs("OWNER");

		expect(screen.getByText("Platform support")).toBeTruthy();
		expect(screen.getByText("Read and write")).toBeTruthy();
		expect(screen.queryByText(/Ticket/u)).toBeNull();
	});

	it("refreshes the list once a request is approved, and shows why an approval failed", async () => {
		grantsHolder.current = [grant("PENDING_TENANT_APPROVAL", "0199a1b2-0000-7000-8000-0000000000a1")];
		const queryClient = new QueryClient();
		const invalidate = vi.spyOn(queryClient, "invalidateQueries");
		roleHolder.current = "OWNER";
		render(
			<QueryClientProvider client={queryClient}>
				<SupportAccessApprovalsCard tenantSlug="acme-coffee" />
			</QueryClientProvider>,
		);

		await act(async (): Promise<void> => {
			await approveCallbacks.current?.onSuccess();
		});
		expect(invalidate).toHaveBeenCalledTimes(1);

		act((): void => {
			approveCallbacks.current?.onError(new Error("The request has expired."));
		});
		expect(screen.getByRole("alert").textContent).not.toBe("");

		// Trying again clears the old error first.
		fireEvent.click(screen.getByRole("button", { name: "Approve access" }));
		expect(screen.queryByRole("alert")).toBeNull();
	});

	it("never asks the API for anyone but the owner", () => {
		renderAs("MANAGER");

		expect(screen.queryByText("Support access")).toBeNull();
		expect(listQuery).toHaveBeenCalledWith({ tenantSlug: "acme-coffee" }, { enabled: false });
	});
});
