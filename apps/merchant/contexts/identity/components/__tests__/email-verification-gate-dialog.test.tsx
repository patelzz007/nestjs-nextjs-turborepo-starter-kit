// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EmailVerificationGateDialog } from "@/contexts/identity/components/email-verification-gate-dialog";
import type { MerchantEnrollmentLock } from "@/contexts/identity/lib/enrollment";

const lock = vi.hoisted((): { current: MerchantEnrollmentLock } => ({ current: { isLocked: false, enrollmentReason: null, disabledTooltip: "" } }));

vi.mock("@/contexts/identity/lib/enrollment", () => ({ useMerchantEnrollmentLock: (): MerchantEnrollmentLock => lock.current }));
// The resend panel has its own suite in @workspace/client.
vi.mock("@workspace/client/lib/contexts/identity/email/verification-panel", () => ({ EmailVerificationPanel: (): React.JSX.Element => <p>resend panel</p> }));

afterEach((): void => {
	cleanup();
	lock.current = { isLocked: false, enrollmentReason: null, disabledTooltip: "" };
});

describe("EmailVerificationGateDialog", () => {
	it("opens nothing once the account is set up", () => {
		render(<EmailVerificationGateDialog />, { wrapper: UiKitTestProviders });

		expect(screen.queryByRole("dialog")).toBeNull();
	});

	it("explains the lock for an unverified email, offering to resend, and steps aside on request", async () => {
		lock.current = { isLocked: true, enrollmentReason: "email_verification", disabledTooltip: "" };
		render(<EmailVerificationGateDialog />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("dialog", { name: "Verify your email to continue" })).toBeTruthy();
		expect(screen.getByText("resend panel")).toBeTruthy();

		fireEvent.click(screen.getByRole("button", { name: "Continue to account" }));
		await waitFor((): void => {
			expect(screen.queryByRole("dialog")).toBeNull();
		});
	});

	it("explains the lock for two-factor set-up, without a resend panel, and closes on Escape", async () => {
		lock.current = { isLocked: true, enrollmentReason: "mfa_enrollment", disabledTooltip: "" };
		render(<EmailVerificationGateDialog />, { wrapper: UiKitTestProviders });

		const dialog = screen.getByRole("dialog", { name: "Set up two-factor authentication to continue" });
		expect(screen.queryByText("resend panel")).toBeNull();

		fireEvent.keyDown(dialog, { key: "Escape" });
		await waitFor((): void => {
			expect(screen.queryByRole("dialog")).toBeNull();
		});
	});
});
