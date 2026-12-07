// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import type { OAuthCallback } from "@kit/api-client/auth";
import { LIST_SLOT_INDEX } from "@workspace/shared";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ROUTES } from "@/lib/routes";

import WebSocialCallbackPage from "../social/callback/page";

const { loginForm } = vi.hoisted(() => ({
	loginForm: vi.fn<(props: { readonly redirectPath?: string; readonly socialLinkedPath?: string; readonly socialCallback?: OAuthCallback }) => null>(() => null),
}));

// The sign-in form is a probe: this suite checks what the server page hands it.
vi.mock("@workspace/client/lib/contexts/identity/forms/login-form", () => ({ LoginForm: loginForm }));
vi.mock("next-themes", () => ({ useTheme: (): { readonly resolvedTheme: string; readonly setTheme: () => void } => ({ resolvedTheme: "light", setTheme: vi.fn() }) }));

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});

describe("WebSocialCallbackPage", () => {
	it("hands the sign-in form what the provider sent back, landing on browse, and a link back on the account page", async () => {
		render(await WebSocialCallbackPage({ searchParams: Promise.resolve({ state: "s1", code: "c1" }) }), { wrapper: UiKitTestProviders });

		expect(loginForm.mock.lastCall?.[LIST_SLOT_INDEX.first]).toMatchObject({
			redirectPath: ROUTES.dashboard.browse,
			socialLinkedPath: ROUTES.dashboard.account,
			socialCallback: { state: "s1", code: "c1", error: null },
		});
	});

	it("hands no callback for a page opened without one, so the plain sign-in form shows", async () => {
		render(await WebSocialCallbackPage({ searchParams: Promise.resolve({}) }), { wrapper: UiKitTestProviders });

		expect(loginForm.mock.lastCall?.[LIST_SLOT_INDEX.first].socialCallback).toBeUndefined();
	});
});
