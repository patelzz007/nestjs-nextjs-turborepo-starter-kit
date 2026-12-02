import { pageExit } from "@workspace/client/testing/navigation";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ROUTES, tenantRoutes } from "@/lib/routes";

import MerchantAccountEntryPage from "../account/page";
import MerchantHomePage from "../page";

const resolveSlug = vi.hoisted(() => vi.fn<() => Promise<string | undefined>>());

vi.mock("@/lib/merchant-server-api", () => ({ resolveMerchantEntryTenantSlug: resolveSlug }));
vi.mock("next/navigation", async (importOriginal) => {
	const { withNavigationSignals } = await import("@workspace/client/testing/navigation");
	return withNavigationSignals(await importOriginal<typeof import("next/navigation")>());
});

afterEach((): void => {
	vi.resetAllMocks();
});

/** Renders a server page for `pageExit`, which only watches how the render ends (what it returns is not used). */
function rendering(page: () => Promise<React.ReactNode>): () => Promise<void> {
	return async (): Promise<void> => {
		await page();
	};
}

describe("merchant entry pages", () => {
	it("open the member's store: its dashboard after sign-in, its account page from /account", async () => {
		resolveSlug.mockResolvedValue("acme-coffee");

		await expect(pageExit(rendering(MerchantHomePage))).resolves.toEqual({ kind: "redirect", url: tenantRoutes("acme-coffee").dashboard });
		await expect(pageExit(rendering(MerchantAccountEntryPage))).resolves.toEqual({
			kind: "redirect",
			url: tenantRoutes("acme-coffee").account,
		});
	});

	it("send someone with no store to onboarding", async () => {
		resolveSlug.mockResolvedValue(undefined);

		await expect(pageExit(rendering(MerchantHomePage))).resolves.toEqual({ kind: "redirect", url: ROUTES.onboarding });
		await expect(pageExit(rendering(MerchantAccountEntryPage))).resolves.toEqual({ kind: "redirect", url: ROUTES.onboarding });
	});
});
