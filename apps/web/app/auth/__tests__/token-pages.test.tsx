// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ROUTES } from "@/lib/routes";

import WebResetPasswordPage from "../reset-password/page";
import WebVerifyEmailPage from "../verify-email/page";

const { searchParams, resetForm, verifyView } = vi.hoisted(() => ({
	searchParams: { current: new URLSearchParams() },
	resetForm: vi.fn<(props: { readonly token: string }) => void>(),
	verifyView: vi.fn<(props: { readonly token: string; readonly settingsHref: string }) => void>(),
}));

vi.mock("next/navigation", () => ({ useSearchParams: (): URLSearchParams => searchParams.current }));
// The forms are specified in @workspace/client; here only the pages' handling of the link's token is under test.
vi.mock("@workspace/client/lib/contexts/identity/forms/reset-password-form", () => ({
	ResetPasswordForm: (props: { readonly token: string }): React.JSX.Element => {
		resetForm(props);
		return <p>reset form</p>;
	},
}));
vi.mock("@workspace/client/lib/contexts/identity/email/verify-email-view", () => ({
	VerifyEmailView: (props: { readonly token: string; readonly settingsHref: string }): React.JSX.Element => {
		verifyView(props);
		return <p>verifying</p>;
	},
}));

function openWith(query: string): void {
	searchParams.current = new URLSearchParams(query);
}

beforeEach((): void => {
	openWith("");
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("WebResetPasswordPage", () => {
	it("hands the link's token to the reset form", () => {
		openWith("token=reset-token");
		render(<WebResetPasswordPage />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("heading", { name: "Create new password" })).toBeTruthy();
		expect(resetForm).toHaveBeenCalledWith({ token: "reset-token" });
		expect(screen.getByRole("link", { name: /back to sign in/iu }).getAttribute("href")).toBe(ROUTES.auth.login);
	});

	it.each([
		["without a token", ""],
		["with an empty token", "token="],
	])("says a link %s is invalid instead of showing the form", (_label, query) => {
		openWith(query);
		render(<WebResetPasswordPage />, { wrapper: UiKitTestProviders });

		expect(screen.getByText("This reset link is invalid. Please request a new password reset email.")).toBeTruthy();
		expect(resetForm).not.toHaveBeenCalled();
	});
});

describe("WebVerifyEmailPage", () => {
	it("verifies the link's token, pointing at account settings for a new link", () => {
		openWith("token=verify-token");
		render(<WebVerifyEmailPage />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("heading", { name: "Verify email" })).toBeTruthy();
		expect(verifyView).toHaveBeenCalledWith({ token: "verify-token", settingsHref: ROUTES.dashboard.account });
	});

	it.each([
		["without a token", ""],
		["with an empty token", "token="],
	])("says a link %s is invalid instead of verifying", (_label, query) => {
		openWith(query);
		render(<WebVerifyEmailPage />, { wrapper: UiKitTestProviders });

		expect(screen.getByText("This verification link is invalid. Request a new verification email from your account settings.")).toBeTruthy();
		expect(verifyView).not.toHaveBeenCalled();
	});
});
