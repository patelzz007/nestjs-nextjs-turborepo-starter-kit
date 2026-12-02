// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import type { AuthUser } from "@workspace/client/lib/contexts/identity";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MERCHANT_EMAIL_ENROLLMENT_DISABLED_TOOLTIP, MERCHANT_MFA_ENROLLMENT_DISABLED_TOOLTIP, useMerchantEnrollmentLock } from "@/contexts/identity/lib/enrollment";

const auth = vi.hoisted((): { user: AuthUser | null } => ({ user: null }));

vi.mock("@workspace/client/lib/contexts/identity", async (importOriginal) => ({
	...(await importOriginal<typeof import("@workspace/client/lib/contexts/identity")>()),
	useAuth: (): object => auth,
}));

const MEMBER: AuthUser = {
	id: "member-1",
	email: "ada@example.com",
	fullName: "Ada Owner",
	isEmailVerified: true,
	isSuperAdmin: false,
	hasAdminAccess: false,
	sessionScope: "full",
	enrollmentReason: null,
	roles: [],
};

afterEach((): void => {
	auth.user = null;
});

describe("useMerchantEnrollmentLock", () => {
	it("locks nothing for a signed-out visitor or a member with a full session", () => {
		expect(renderHook(useMerchantEnrollmentLock).result.current).toEqual({
			isLocked: false,
			enrollmentReason: null,
			disabledTooltip: MERCHANT_EMAIL_ENROLLMENT_DISABLED_TOOLTIP,
		});

		auth.user = MEMBER;
		expect(renderHook(useMerchantEnrollmentLock).result.current).toMatchObject({ isLocked: false, enrollmentReason: null });
	});

	it("locks the portal until two-factor is set up, saying so", () => {
		auth.user = { ...MEMBER, sessionScope: "restricted", enrollmentReason: "mfa_enrollment" };

		expect(renderHook(useMerchantEnrollmentLock).result.current).toEqual({
			isLocked: true,
			enrollmentReason: "mfa_enrollment",
			disabledTooltip: MERCHANT_MFA_ENROLLMENT_DISABLED_TOOLTIP,
		});
	});

	it("locks the portal until the email is verified, saying so", () => {
		auth.user = { ...MEMBER, sessionScope: "restricted", enrollmentReason: "email_verification", isEmailVerified: false };

		expect(renderHook(useMerchantEnrollmentLock).result.current).toEqual({
			isLocked: true,
			enrollmentReason: "email_verification",
			disabledTooltip: MERCHANT_EMAIL_ENROLLMENT_DISABLED_TOOLTIP,
		});
	});
});
