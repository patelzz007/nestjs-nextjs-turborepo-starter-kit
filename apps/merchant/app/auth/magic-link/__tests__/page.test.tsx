// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { LIST_SLOT_INDEX } from "@workspace/shared";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ROUTES } from "@/lib/routes";

import MerchantMagicLinkPage from "../page";

const { loginForm } = vi.hoisted(() => ({
	loginForm: vi.fn<(props: { readonly mode?: string; readonly redirectPath?: string; readonly magicLinkToken?: string }) => null>(() => null),
}));

// The sign-in form is a probe: this suite checks what the server page hands it.
vi.mock("@workspace/client/lib/contexts/identity/forms/login-form", () => ({ LoginForm: loginForm }));
vi.mock("next-themes", () => ({ useTheme: (): { readonly resolvedTheme: string; readonly setTheme: () => void } => ({ resolvedTheme: "light", setTheme: vi.fn() }) }));

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});

describe("MerchantMagicLinkPage", () => {
	it("hands the merchant sign-in form the link's token, landing on the store entry", async () => {
		render(await MerchantMagicLinkPage({ searchParams: Promise.resolve({ token: "magic-token" }) }), { wrapper: UiKitTestProviders });

		expect(loginForm.mock.lastCall?.[LIST_SLOT_INDEX.first]).toMatchObject({ mode: "merchant", redirectPath: ROUTES.home, magicLinkToken: "magic-token" });
	});

	it("hands no token for a link without one", async () => {
		render(await MerchantMagicLinkPage({ searchParams: Promise.resolve({}) }), { wrapper: UiKitTestProviders });

		expect(loginForm.mock.lastCall?.[LIST_SLOT_INDEX.first].magicLinkToken).toBeUndefined();
	});
});
