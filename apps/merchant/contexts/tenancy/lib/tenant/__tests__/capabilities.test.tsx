// @vitest-environment jsdom
// The member's capabilities in the store the URL names: read from the active membership, and none at all (fail
// closed) while there is no membership.
import { renderHook } from "@testing-library/react";
import type { TenantContextResponse } from "@workspace/shared";
import { describe, expect, it, vi } from "vitest";

import { TWO_STORE_CONTEXT } from "@/testing/tenant-context";

type Membership = TenantContextResponse["membership"];

const active = vi.hoisted((): { membership: Membership | undefined; isLoading: boolean } => ({ membership: undefined, isLoading: true }));

vi.mock("@/features/tenant-context/facade", () => ({
	useActiveMembership: (): { readonly membership: Membership | undefined; readonly isLoading: boolean } => active,
}));

const { useMerchantCapabilities } = await import("@/contexts/tenancy/lib/tenant/capabilities");

describe("useMerchantCapabilities", () => {
	it("holds no capability and no policy while the membership is unknown", () => {
		active.membership = undefined;
		active.isLoading = true;

		const { result } = renderHook(useMerchantCapabilities);

		expect(result.current).toEqual({ membership: undefined, capabilities: [], isLoading: true, isPolicyReady: false });
	});

	it("reads the capabilities the API granted the active membership", () => {
		const { membership } = TWO_STORE_CONTEXT;
		active.membership = membership;
		active.isLoading = false;

		const { result } = renderHook(useMerchantCapabilities);

		expect(result.current).toMatchObject({ membership, isLoading: false, isPolicyReady: true });
		expect(result.current.capabilities.length).toBeGreaterThan(0);
	});
});
