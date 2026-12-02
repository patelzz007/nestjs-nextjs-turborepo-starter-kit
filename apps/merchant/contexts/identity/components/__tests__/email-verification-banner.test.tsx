// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EmailVerificationBanner } from "@/contexts/identity/components/email-verification-banner";
import type { MerchantEnrollmentLock } from "@/contexts/identity/lib/enrollment";

const lock = vi.hoisted((): { current: MerchantEnrollmentLock } => ({ current: { isLocked: false, enrollmentReason: null, disabledTooltip: "" } }));

vi.mock("@/contexts/identity/lib/enrollment", () => ({ useMerchantEnrollmentLock: (): MerchantEnrollmentLock => lock.current }));
vi.mock("@/contexts/tenancy", () => ({ useTenantPath: (path: string): string => `/t/acme-coffee${path}` }));

afterEach((): void => {
	cleanup();
	lock.current = { isLocked: false, enrollmentReason: null, disabledTooltip: "" };
});

describe("EmailVerificationBanner", () => {
	it("shows nothing once the account is set up", () => {
		const { container } = render(<EmailVerificationBanner />);

		expect(container.textContent).toBe("");
	});

	it("asks for email verification, linking to the store's account page", () => {
		lock.current = { isLocked: true, enrollmentReason: "email_verification", disabledTooltip: "" };
		render(<EmailVerificationBanner />);

		expect(screen.getByText(/^Verify your email to unlock the merchant portal\./u)).toBeTruthy();
		expect(screen.getByRole("link", { name: "Go to account" }).getAttribute("href")).toBe("/t/acme-coffee/account");
	});

	it("asks for two-factor set-up when that is what is missing", () => {
		lock.current = { isLocked: true, enrollmentReason: "mfa_enrollment", disabledTooltip: "" };
		render(<EmailVerificationBanner />);

		expect(screen.getByText(/^Set up two-factor authentication to unlock the merchant portal\./u)).toBeTruthy();
	});
});
