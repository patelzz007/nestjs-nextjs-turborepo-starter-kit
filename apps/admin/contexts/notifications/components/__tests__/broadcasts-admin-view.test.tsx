// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SessionAbilityProvider } from "@workspace/client/lib/contexts/authorization";
import { epochMs, PERMISSION, type BroadcastResponse, type CapabilitySlug } from "@workspace/shared";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BroadcastsAdminView } from "@/contexts/notifications/components/broadcasts-admin-view";

interface MutationOptions {
	readonly onSuccess: () => Promise<void>;
	readonly onError: (error: Error) => void;
}

const { broadcastsQuery, reportsQuery, approveMutate, cancelMutate, reviewMutate, toastSuccess, toastError } = vi.hoisted(() => ({
	broadcastsQuery: vi.fn(),
	reportsQuery: vi.fn(),
	approveMutate: vi.fn(),
	cancelMutate: vi.fn(),
	reviewMutate: vi.fn(),
	toastSuccess: vi.fn<(message: { readonly title: string; readonly description?: string }) => void>(),
	toastError: vi.fn<(message: { readonly title: string; readonly description?: string }) => void>(),
}));

/** How the next approval, cancellation or review ends: done, or refused with this error. */
let outcome: "done" | Error = "done";
/** What the signed-in staff member may do. */
let grants: readonly CapabilitySlug[] = [];

/** A mutation that records its input with `record`, then reports `outcome` through the page's own callbacks. */
function scriptedMutation(record: (input: object) => void): { readonly useMutation: (options: MutationOptions) => object } {
	return {
		useMutation: (options: MutationOptions): object => ({
			isPending: false,
			mutate: (input: object): void => {
				record(input);
				if (outcome === "done") {
					void options.onSuccess();
				} else {
					options.onError(outcome);
				}
			},
		}),
	};
}

vi.mock("@tanstack/react-query", async (importOriginal) => ({
	...(await importOriginal<object>()),
	useQueryClient: (): object => ({ invalidateQueries: (): Promise<void> => Promise.resolve() }),
}));
vi.mock("@workspace/ui/components/toast", async (importOriginal) => ({
	...(await importOriginal<typeof import("@workspace/ui/components/toast")>()),
	toastMessage: { success: toastSuccess, error: toastError, info: vi.fn(), warning: vi.fn() },
}));
vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			notificationsAdmin: {
				broadcasts: { useQuery: broadcastsQuery },
				broadcastReports: { useQuery: reportsQuery },
				approveBroadcast: scriptedMutation(approveMutate),
				cancelBroadcast: scriptedMutation(cancelMutate),
				reviewBroadcastReport: scriptedMutation(reviewMutate),
			},
		},
	}),
}));

/** Every permission the page checks: create, approve and cancel broadcasts; list and review reports. */
const BROADCAST_GRANTS: readonly CapabilitySlug[] = [
	PERMISSION.BROADCAST.CREATE,
	PERMISSION.BROADCAST.APPROVE,
	PERMISSION.BROADCAST.DELETE,
	PERMISSION.BROADCAST_REPORT.LIST,
	PERMISSION.BROADCAST_REPORT.UPDATE,
];

function Providers({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
	return (
		<UiKitTestProviders>
			<SessionAbilityProvider capabilities={grants} namespace="platform">
				{children}
			</SessionAbilityProvider>
		</UiKitTestProviders>
	);
}

const ID = "0193f2c4-0000-7000-8000-0000000000b1";
const NOTICE: BroadcastResponse = {
	id: ID,
	tenantId: null,
	status: "PENDING_APPROVAL",
	title: "Planned maintenance",
	body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Down for 10 minutes on Sunday." }] }] },
	audience: { kind: "platform-users", surfaces: ["CUSTOMER"], signedUpAfter: null, tenantStates: null },
	channels: ["IN_APP"],
	category: "PRODUCT",
	sendMode: "INSTANT",
	sendAt: null,
	localSendAt: null,
	audienceCount: 1200,
	authorUserId: ID,
	approverUserId: null,
	sendingStartedAt: null,
	completedAt: null,
	cancelledAt: null,
	pausedAt: null,
	pauseReason: null,
	results: [],
	openReports: 0,
	createdAt: epochMs(0),
	updatedAt: epochMs(0),
	isDeleted: false,
	deletedAt: null,
};

beforeEach((): void => {
	outcome = "done";
	grants = BROADCAST_GRANTS;
	broadcastsQuery.mockReturnValue({ data: { data: [NOTICE] } });
	reportsQuery.mockReturnValue({
		data: {
			data: [
				{
					id: "0193f2c4-0000-7000-8000-0000000000f1",
					broadcastId: ID,
					broadcastTitle: "Flash sale",
					tenantId: ID,
					tenantName: "Sunrise Cafe",
					reason: "SPAM",
					note: null,
					status: "OPEN",
					reviewedAt: null,
					tenantStrikesInWindow: 1,
					createdAt: epochMs(0),
					updatedAt: epochMs(0),
					isDeleted: false,
					deletedAt: null,
				},
			],
		},
	});
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("BroadcastsAdminView", () => {
	it("approves a notice waiting for a second person, and can still cancel it", () => {
		render(<BroadcastsAdminView />, { wrapper: Providers });
		expect(screen.getByText("Waiting for approval")).toBeTruthy();
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Approve" }));
			fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
		});

		expect(approveMutate).toHaveBeenCalledWith({ broadcastId: ID });
		expect(cancelMutate).toHaveBeenCalledWith({ broadcastId: ID });
	});

	it("reads the message on demand", () => {
		render(<BroadcastsAdminView />, { wrapper: Providers });
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Read message" }));
		});

		expect(screen.getByText("Down for 10 minutes on Sunday.")).toBeTruthy();
	});

	it("reviews an open report", () => {
		render(<BroadcastsAdminView />, { wrapper: Providers });
		expect(screen.getByText("Spam · Flash sale")).toBeTruthy();
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Uphold" }));
		});

		expect(reviewMutate).toHaveBeenCalledWith(expect.objectContaining({ reportId: "0193f2c4-0000-7000-8000-0000000000f1", decision: "uphold" }));
	});

	it("says how each approval, cancellation and review went", async () => {
		render(<BroadcastsAdminView />, { wrapper: Providers });

		fireEvent.click(screen.getByRole("button", { name: "Approve" }));
		fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
		fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
		fireEvent.click(screen.getByRole("button", { name: "Resume broadcast" }));
		await vi.waitFor((): void => {
			expect(toastSuccess.mock.calls.map(([message]) => message.title)).toEqual(["Approved", "Cancelled", "Report reviewed", "Report reviewed"]);
		});
		expect(reviewMutate).toHaveBeenCalledWith(expect.objectContaining({ decision: "dismiss" }));
		expect(reviewMutate).toHaveBeenCalledWith(expect.objectContaining({ decision: "resume" }));

		outcome = new Error("refused");
		fireEvent.click(screen.getByRole("button", { name: "Approve" }));
		fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
		fireEvent.click(screen.getByRole("button", { name: "Uphold" }));
		expect(toastError.mock.calls.map(([message]) => message.title)).toEqual([
			"Could not approve the broadcast",
			"Could not cancel the broadcast",
			"Could not review the report",
		]);
	});

	it("names a tenant's broadcast without a link, with its open reports, and a report's note", () => {
		broadcastsQuery.mockReturnValue({ data: { data: [{ ...NOTICE, tenantId: ID, status: "SENT", audienceCount: null, openReports: 2 }] } });
		reportsQuery.mockReturnValue({
			data: {
				data: [
					{
						id: "0193f2c4-0000-7000-8000-0000000000f2",
						broadcastId: ID,
						broadcastTitle: "Notice",
						tenantId: null,
						tenantName: null,
						reason: "SCAM",
						note: "Asks for card details",
						status: "OPEN",
						reviewedAt: null,
						tenantStrikesInWindow: 0,
						createdAt: epochMs(0),
						updatedAt: epochMs(0),
						isDeleted: false,
						deletedAt: null,
					},
				],
			},
		});
		render(<BroadcastsAdminView />, { wrapper: Providers });

		expect(screen.queryByRole("link", { name: "Planned maintenance" })).toBeNull();
		expect(screen.getByText("Tenant broadcast · IN_APP · 2 open reports")).toBeTruthy();
		expect(screen.getByText("Platform · 0 strikes in 90 days · “Asks for card details”")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
		expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
	});

	it("draws placeholders while broadcasts and reports load, and says when there are none", () => {
		broadcastsQuery.mockReturnValue({ data: undefined });
		reportsQuery.mockReturnValue({ data: undefined });
		render(<BroadcastsAdminView />, { wrapper: Providers });
		expect(screen.queryByText("No broadcasts yet.")).toBeNull();
		cleanup();

		broadcastsQuery.mockReturnValue({ data: { data: [] } });
		reportsQuery.mockReturnValue({ data: { data: [] } });
		render(<BroadcastsAdminView />, { wrapper: Providers });
		expect(screen.getByText("No broadcasts yet.")).toBeTruthy();
		expect(screen.getByText("Nothing to review.")).toBeTruthy();
	});

	it("shows a reader neither the reports, the review buttons nor New broadcast", () => {
		grants = [PERMISSION.BROADCAST_REPORT.LIST];
		render(<BroadcastsAdminView />, { wrapper: Providers });
		expect(screen.queryByRole("link", { name: /New broadcast/u })).toBeNull();
		expect(screen.queryByRole("button", { name: "Uphold" })).toBeNull();
		cleanup();

		grants = [];
		render(<BroadcastsAdminView />, { wrapper: Providers });
		expect(screen.queryByText("Open reports")).toBeNull();
	});
});
