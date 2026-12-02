// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { epochMs, type Envelope, type MfaRecoveryStatusResponse, type UserResponse } from "@workspace/shared";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { envelopeFixture, userFixture } from "../../../../../testing/auth-fixtures";
import { MFA_RECOVERY_LOADING_LABELS, MFA_RECOVERY_STATUS_LOADING_LABELS, MfaRecoveryRequestPanel } from "../recovery-request-panel";

/** What a stubbed query answers. */
interface QueryState<Data> {
	readonly data: Data | undefined;
	readonly isPending: boolean;
}

const mocks = vi.hoisted(() => ({
	me: vi.fn<() => QueryState<Envelope<UserResponse>>>(),
	status: vi.fn<() => QueryState<Envelope<MfaRecoveryStatusResponse>>>(),
	noop: vi.fn<() => Promise<void>>(),
	initiate: vi.fn<(input: { readonly reason?: string }) => Promise<Envelope<{ readonly message: string }>>>(),
}));

vi.mock("../../index", () => {
	const api = {
		auth: {
			me: { useQuery: (): QueryState<Envelope<UserResponse>> => mocks.me() },
			mfaRecoveryStatus: {
				useQuery: (): QueryState<Envelope<MfaRecoveryStatusResponse>> & { readonly refetch: typeof mocks.noop } => ({ ...mocks.status(), refetch: mocks.noop }),
			},
			mfaRecoveryInitiate: {
				useMutation: (): { readonly mutateAsync: typeof mocks.initiate; readonly isPending: boolean } => ({ mutateAsync: mocks.initiate, isPending: false }),
			},
		},
	};
	return { useAuth: (): { readonly api: typeof api } => ({ api }) };
});

const ENROLLED: QueryState<Envelope<UserResponse>> = { data: envelopeFixture(userFixture({ twoFactorEnabled: true })), isPending: false };
const NO_REQUEST: QueryState<Envelope<MfaRecoveryStatusResponse>> = {
	data: envelopeFixture({ status: "NONE", message: "You have no recovery request." }),
	isPending: false,
};

beforeEach((): void => {
	mocks.me.mockReturnValue(ENROLLED);
	mocks.status.mockReturnValue(NO_REQUEST);
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("MfaRecoveryRequestPanel loading", () => {
	it("draws the panel's shape — not the 'enroll first' notice — until the account answers", (): void => {
		mocks.me.mockReturnValue({ data: undefined, isPending: true });
		render(<MfaRecoveryRequestPanel />, { wrapper: UiKitTestProviders });

		const status = screen.getByRole("status");
		expect(status.getAttribute("aria-busy")).toBe("true");
		expect(status.textContent).toBe(MFA_RECOVERY_LOADING_LABELS.loading);
		expect(screen.queryByText(/available after you enroll/u)).toBeNull();
		expect(screen.queryByRole("button", { name: "Request MFA recovery" })).toBeNull();
	});

	it("shows a status-box skeleton while the current request loads, with the form ready", (): void => {
		mocks.status.mockReturnValue({ data: undefined, isPending: true });
		render(<MfaRecoveryRequestPanel />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("status").textContent).toBe(MFA_RECOVERY_STATUS_LOADING_LABELS.loading);
		expect(screen.getByRole("button", { name: "Request MFA recovery" })).toBeTruthy();
	});

	it("shows the request's status once both answers are in, with nothing busy", (): void => {
		render(<MfaRecoveryRequestPanel />, { wrapper: UiKitTestProviders });

		expect(screen.getByText("No active request")).toBeTruthy();
		expect(screen.queryByRole("status")).toBeNull();
	});

	it("explains enrollment comes first once the account says two-factor is off", (): void => {
		mocks.me.mockReturnValue({ data: envelopeFixture(userFixture({ twoFactorEnabled: false })), isPending: false });
		render(<MfaRecoveryRequestPanel />, { wrapper: UiKitTestProviders });

		expect(screen.getByText(/available after you enroll/u)).toBeTruthy();
		expect(screen.queryByRole("status")).toBeNull();
	});
});

describe("MfaRecoveryRequestPanel request", () => {
	it.each<[MfaRecoveryStatusResponse["status"], string, boolean]>([
		["PENDING", "Pending administrator review", false],
		["APPROVED", "Approved — MFA will be cleared after the security delay", false],
		["DENIED", "Denied", true],
		["COMPLETED", "Completed — you can enroll a new authenticator", true],
	])("reads a %s request and offers a new one only when it is settled", (status, label, canRequest) => {
		mocks.status.mockReturnValue({ data: envelopeFixture({ status, message: "Status message." }), isPending: false });
		render(<MfaRecoveryRequestPanel />, { wrapper: UiKitTestProviders });

		expect(screen.getByText(label)).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Request MFA recovery" }) !== null).toBe(canRequest);
	});

	it("shows when an approved request unlocks", () => {
		mocks.status.mockReturnValue({ data: envelopeFixture({ status: "APPROVED", message: "Approved.", scheduledUnlockAt: epochMs(1_786_428_000_000) }), isPending: false });
		render(<MfaRecoveryRequestPanel />, { wrapper: UiKitTestProviders });

		expect(screen.getByText(/^Scheduled unlock: /u)).toBeTruthy();
	});

	it("sends the reason (trimmed), confirms the request and reloads its status", async () => {
		mocks.noop.mockResolvedValue(undefined);
		const initiate = vi
			.fn<(input: { readonly reason?: string }) => Promise<Envelope<{ readonly message: string }>>>()
			.mockResolvedValue(envelopeFixture({ message: "Request sent." }));
		mocks.initiate.mockImplementation(initiate);
		render(<MfaRecoveryRequestPanel />, { wrapper: UiKitTestProviders });

		fireEvent.change(screen.getByLabelText("Why you need help (optional)"), { target: { value: "  Lost my phone  " } });
		fireEvent.click(screen.getByRole("button", { name: "Request MFA recovery" }));

		expect(await screen.findByText("Request sent.")).toBeTruthy();
		expect(initiate).toHaveBeenCalledWith({ reason: "Lost my phone" });
		expect(mocks.noop).toHaveBeenCalled();
		expect(screen.getByLabelText<HTMLTextAreaElement>("Why you need help (optional)").value).toBe("");
	});

	it("sends no reason when none was given, and shows why a request failed", async () => {
		mocks.initiate.mockRejectedValue(new Error("Too many requests"));
		render(<MfaRecoveryRequestPanel />, { wrapper: UiKitTestProviders });

		fireEvent.click(screen.getByRole("button", { name: "Request MFA recovery" }));

		expect(await screen.findByText("Too many requests")).toBeTruthy();
		expect(mocks.initiate).toHaveBeenCalledWith({ reason: undefined });
	});
});
