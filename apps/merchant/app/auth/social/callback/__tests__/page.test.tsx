// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import type { OAuthCallback } from "@kit/api-client/auth";
import { LIST_SLOT_INDEX } from "@workspace/shared";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ROUTES } from "@/lib/routes";

import MerchantSocialCallbackPage from "../page";

const { loginForm } = vi.hoisted(() => ({
	loginForm: vi.fn<(props: { readonly mode?: string; readonly redirectPath?: string; readonly socialLinkedPath?: string; readonly socialCallback?: OAuthCallback }) => null>(
		() => null,
	),
}));

// The sign-in form is a probe: this suite checks what the server page hands it.
vi.mock("@workspace/client/lib/contexts/identity/forms/login-form", () => ({ LoginForm: loginForm }));
vi.mock("next-themes", () => ({ useTheme: (): { readonly resolvedTheme: string; readonly setTheme: () => void } => ({ resolvedTheme: "light", setTheme: vi.fn() }) }));

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});

describe("MerchantSocialCallbackPage", () => {
	it("hands the merchant sign-in form what the provider sent back, a link returning to the account", async () => {
		render(await MerchantSocialCallbackPage({ searchParams: Promise.resolve({ state: "s1", code: "c1" }) }), { wrapper: UiKitTestProviders });

		expect(loginForm.mock.lastCall?.[LIST_SLOT_INDEX.first]).toMatchObject({
			mode: "merchant",
			redirectPath: ROUTES.home,
			socialLinkedPath: ROUTES.account,
			socialCallback: { state: "s1", code: "c1", error: null },
		});
	});

	it("hands no callback for a page opened without one", async () => {
		render(await MerchantSocialCallbackPage({ searchParams: Promise.resolve({}) }), { wrapper: UiKitTestProviders });

		expect(loginForm.mock.lastCall?.[LIST_SLOT_INDEX.first].socialCallback).toBeUndefined();
	});
});
