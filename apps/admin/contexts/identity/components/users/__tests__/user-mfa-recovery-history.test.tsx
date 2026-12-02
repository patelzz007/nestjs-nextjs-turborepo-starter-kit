// @vitest-environment jsdom
// A 2FA user's recovery history: no requests says so; the latest request opens in the review panel, which refetches
// the history once it is reviewed; and several requests add a pointer to the queue for the older ones.
import { act, cleanup, render, screen } from "@testing-library/react";
import { epochMs } from "@workspace/shared";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UserMfaRecoveryPanel } from "@/contexts/identity/components/users/user-mfa-recovery-panel";

/** How the history query answers: its rows and the server's count of them. */
interface HistoryAnswer {
	rows: readonly object[];
	total: number;
}

/** The review panel's "reviewed" callback, as the history last passed it. */
interface ReviewProbe {
	onReviewed: (() => void) | undefined;
}

const history = vi.hoisted((): HistoryAnswer => ({ rows: [], total: 0 }));
const review = vi.hoisted((): ReviewProbe => ({ onReviewed: undefined }));
const { refetch } = vi.hoisted(() => ({ refetch: vi.fn<() => Promise<void>>() }));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			auth: {
				adminMfaRecoveryRequests: {
					useQuery: (): object => ({
						data: {
							data: history.rows,
							meta: {
								correlationId: "corr-history",
								timestamp: epochMs(1_790_000_000_000),
								page: 1,
								limit: 1,
								total: history.total,
								totalPages: Math.max(1, history.total),
								nextCursor: null,
								hasNext: history.total > 1,
								hasPrevious: false,
							},
						},
						isError: false,
						isLoading: false,
						refetch,
					}),
				},
			},
		},
	}),
}));

// The review panel has its own tests; here it reports which request it shows and keeps its callback.
vi.mock("@/contexts/identity/components/security/mfa-recovery-review-panel", () => ({
	MfaRecoveryReviewPanel: ({ request, onReviewed }: { readonly request: { readonly userEmail: string }; readonly onReviewed: () => void }): React.JSX.Element => {
		review.onReviewed = onReviewed;
		return <p>Reviewing {request.userEmail}</p>;
	},
}));

const USER_ID = "3f2a8c3e-7a53-4f5c-9d0a-0d6a6b8f2c11";
const LATEST = { id: "5a1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a01", userId: USER_ID, userEmail: "jane@example.com" };

function renderPanel(): void {
	render(<UserMfaRecoveryPanel userId={USER_ID} userFullName="Jane Doe" userEmail="jane@example.com" twoFactorEnabled />, { wrapper: UiKitTestProviders });
}

beforeEach((): void => {
	history.rows = [];
	history.total = 0;
	review.onReviewed = undefined;
	refetch.mockResolvedValue(undefined);
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("the user's MFA recovery history", () => {
	it("says the user has no recovery requests", () => {
		renderPanel();
		expect(screen.getByText(/^No MFA recovery requests for this user\./u)).toBeTruthy();
	});

	it("reviews the latest request and refetches the history once it is reviewed", () => {
		history.rows = [LATEST];
		history.total = 1;
		renderPanel();

		expect(screen.getByText("Reviewing jane@example.com")).toBeTruthy();
		expect(screen.queryByRole("link", { name: "MFA recovery queue" })).toBeNull();
		act((): void => {
			review.onReviewed?.();
		});
		expect(refetch).toHaveBeenCalledTimes(1);
	});

	it("points to the queue for the older of several requests", () => {
		history.rows = [LATEST];
		history.total = 3;
		renderPanel();

		expect(screen.getByText(/Showing the most recent of 3 requests\./u)).toBeTruthy();
		expect(screen.getByRole("link", { name: "MFA recovery queue" })).toBeTruthy();
	});
});
