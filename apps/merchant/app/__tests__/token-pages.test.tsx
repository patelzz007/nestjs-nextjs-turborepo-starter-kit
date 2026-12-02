// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ROUTES } from "@/lib/routes";

import MerchantVerifyEmailPage from "../auth/verify-email/page";
import MerchantOnboardingPage from "../onboarding/page";

const { searchParams, onboarding, verify } = vi.hoisted(() => ({
	searchParams: { current: new URLSearchParams() },
	onboarding: vi.fn<(props: { readonly token: string; readonly loginHref: string }) => void>(),
	verify: vi.fn<(props: object) => void>(),
}));

vi.mock("next/navigation", () => ({ useSearchParams: (): URLSearchParams => searchParams.current }));
vi.mock("@/contexts/tenancy/lib/tenant/use-tenant-path", () => ({ useTenantPath: (path: string): string => `/t/acme-coffee${path}` }));
// The onboarding and verification views are specified in @workspace/client: here only each page's token handling is under test.
vi.mock("@workspace/client/lib/contexts/tenancy/onboarding/view", () => ({
	MerchantOnboardingView: (props: { readonly token: string; readonly loginHref: string }): React.JSX.Element => {
		onboarding(props);
		return <p>onboarding</p>;
	},
	MerchantOnboardingViewSkeleton: (): React.JSX.Element => <p>onboarding skeleton</p>,
}));
vi.mock("@workspace/client/lib/contexts/identity/email/verify-email-view", () => ({
	VerifyEmailView: (props: object): React.JSX.Element => {
		verify(props);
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

describe("MerchantOnboardingPage", () => {
	it("hands the link's token to the onboarding view, with the way to sign in", () => {
		openWith("token=onboard-token");
		render(<MerchantOnboardingPage />, { wrapper: UiKitTestProviders });

		expect(onboarding).toHaveBeenCalledWith({ token: "onboard-token", loginHref: ROUTES.auth.login });
	});

	it.each(["", "token="])("says a link without a token (%j) is invalid", (query) => {
		openWith(query);
		render(<MerchantOnboardingPage />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("heading", { name: "Invalid onboarding link" })).toBeTruthy();
		expect(onboarding).not.toHaveBeenCalled();
	});
});

describe("MerchantVerifyEmailPage", () => {
	it("verifies the link's token, pointing at the store's account page for a new link", () => {
		openWith("token=verify-token");
		render(<MerchantVerifyEmailPage />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("heading", { name: "Verify email" })).toBeTruthy();
		expect(verify).toHaveBeenCalledWith({ token: "verify-token", settingsHref: "/t/acme-coffee/account", successRedirectHref: ROUTES.home, loginHref: ROUTES.auth.login });
	});

	it.each(["", "token="])("says a link without a token (%j) is invalid", (query) => {
		openWith(query);
		render(<MerchantVerifyEmailPage />, { wrapper: UiKitTestProviders });

		expect(screen.getByText("This verification link is invalid. Request a new verification email from your account page.")).toBeTruthy();
		expect(verify).not.toHaveBeenCalled();
	});
});
