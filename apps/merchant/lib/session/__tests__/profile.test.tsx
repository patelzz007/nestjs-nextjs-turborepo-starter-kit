// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useMerchantSessionProfile } from "@/lib/session/profile";

const auth = vi.hoisted((): { user: { readonly fullName: string; readonly email: string } | null; isLoading: boolean } => ({ user: null, isLoading: false }));

vi.mock("@workspace/client/lib/contexts/identity", () => ({ useAuth: (): object => auth }));

afterEach((): void => {
	auth.user = null;
	auth.isLoading = false;
});

describe("useMerchantSessionProfile", () => {
	it("names the signed-in member", () => {
		auth.user = { fullName: "Ada Owner", email: "ada@example.com" };

		expect(renderHook(useMerchantSessionProfile).result.current).toEqual({ fullName: "Ada Owner", email: "ada@example.com", isLoading: false });
	});

	it("is still loading only while the session check runs and no one is known yet", () => {
		auth.isLoading = true;
		expect(renderHook(useMerchantSessionProfile).result.current).toEqual({ fullName: "Guest", email: "", isLoading: true });

		auth.user = { fullName: "Ada Owner", email: "ada@example.com" };
		expect(renderHook(useMerchantSessionProfile).result.current.isLoading).toBe(false);
	});

	it("shows a guest once the check found no one", () => {
		expect(renderHook(useMerchantSessionProfile).result.current).toEqual({ fullName: "Guest", email: "", isLoading: false });
	});
});
