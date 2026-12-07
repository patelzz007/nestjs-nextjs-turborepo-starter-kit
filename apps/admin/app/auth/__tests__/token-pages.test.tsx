// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { LIST_SLOT_INDEX } from "@workspace/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import AdminForgotPasswordPage from "../forgot-password/page";
import AdminMagicLinkPage from "../magic-link/page";
import AdminResetPasswordPage from "../reset-password/page";
import AdminSocialCallbackPage from "../social/callback/page";
import { ROUTES } from "@/lib/routes";
import type { OAuthCallback } from "@kit/api-client/auth";
import AdminVerifyEmailPage from "../verify-email/page";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";

const { resetPasswordForm, verifyEmailView, loginForm } = vi.hoisted(() => ({
	resetPasswordForm: vi.fn<(props: { readonly token: string }) => null>(() => null),
	verifyEmailView: vi.fn<(props: { readonly token: string }) => null>(() => null),
	loginForm: vi.fn<(props: { readonly mode?: string; readonly magicLinkToken?: string; readonly socialCallback?: OAuthCallback; readonly socialLinkedPath?: string }) => null>(
		() => null,
	),
}));

// The token forms are probes: this suite checks what the server pages hand them.
vi.mock("@workspace/client/lib/contexts/identity/forms/reset-password-form", () => ({ ResetPasswordForm: resetPasswordForm }));
vi.mock("@workspace/client/lib/contexts/identity/email/verify-email-view", () => ({ VerifyEmailView: verifyEmailView }));
vi.mock("@workspace/client/lib/contexts/identity/forms/forgot-password-form", () => ({ ForgotPasswordForm: (): null => null }));
vi.mock("@workspace/client/lib/contexts/identity/forms/login-form", () => ({ LoginForm: loginForm }));
vi.mock("next-themes", () => ({ useTheme: (): { readonly resolvedTheme: string; readonly setTheme: () => void } => ({ resolvedTheme: "light", setTheme: vi.fn() }) }));

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});

describe("token auth pages", () => {
	it("binds the reset form to the emailed token", async () => {
		render(await AdminResetPasswordPage({ searchParams: Promise.resolve({ token: "reset-token" }) }), { wrapper: UiKitTestProviders });
		expect(resetPasswordForm.mock.lastCall?.[LIST_SLOT_INDEX.first].token).toBe("reset-token");
	});

	it("shows the invalid-link notice for a reset link without a token", async () => {
		render(await AdminResetPasswordPage({ searchParams: Promise.resolve({}) }), { wrapper: UiKitTestProviders });
		expect(resetPasswordForm).not.toHaveBeenCalled();
		expect(screen.getByRole("alert").textContent).toContain("This reset link is invalid");
	});

	it("binds the verify view to the emailed token and states the shared link lifetime", async () => {
		render(await AdminVerifyEmailPage({ searchParams: Promise.resolve({ token: "verify-token" }) }), { wrapper: UiKitTestProviders });
		expect(verifyEmailView.mock.lastCall?.[LIST_SLOT_INDEX.first].token).toBe("verify-token");
		expect(screen.getByText("Expires after 24 hours")).toBeDefined();
	});

	it("shows the invalid-link notice for a verify link with a repeated token", async () => {
		render(await AdminVerifyEmailPage({ searchParams: Promise.resolve({ token: ["a", "b"] }) }), { wrapper: UiKitTestProviders });
		expect(verifyEmailView).not.toHaveBeenCalled();
		expect(screen.getByRole("alert").textContent).toContain("This verification link is invalid");
	});

	it("hands the admin sign-in form the magic link's token, and no token when the link has none", async () => {
		render(await AdminMagicLinkPage({ searchParams: Promise.resolve({ token: " magic-token " }) }), { wrapper: UiKitTestProviders });
		expect(loginForm.mock.lastCall?.[LIST_SLOT_INDEX.first]).toMatchObject({ mode: "admin", magicLinkToken: "magic-token" });

		render(await AdminMagicLinkPage({ searchParams: Promise.resolve({ token: ["a", "b"] }) }), { wrapper: UiKitTestProviders });
		expect(loginForm.mock.lastCall?.[LIST_SLOT_INDEX.first].magicLinkToken).toBeUndefined();
	});

	it("hands the admin sign-in form what a provider sent back, a link returning to the security settings", async () => {
		render(await AdminSocialCallbackPage({ searchParams: Promise.resolve({ state: "s1", code: "c1" }) }), { wrapper: UiKitTestProviders });
		expect(loginForm.mock.lastCall?.[LIST_SLOT_INDEX.first]).toMatchObject({
			mode: "admin",
			socialCallback: { state: "s1", code: "c1", error: null },
			socialLinkedPath: ROUTES.account.security,
		});

		render(await AdminSocialCallbackPage({ searchParams: Promise.resolve({}) }), { wrapper: UiKitTestProviders });
		expect(loginForm.mock.lastCall?.[LIST_SLOT_INDEX.first].socialCallback).toBeUndefined();
	});

	it("states the shared reset-link lifetime on the forgot-password page", () => {
		render(AdminForgotPasswordPage(), { wrapper: UiKitTestProviders });
		expect(screen.getByText("Links expire after 1 hour")).toBeDefined();
	});
});
