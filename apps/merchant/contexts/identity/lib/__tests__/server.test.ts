import { afterEach, describe, expect, it, vi } from "vitest";

import { getMerchantServerSession } from "@/contexts/identity/lib/server";

/** The cookies the browser sent, by name. */
const jar = vi.hoisted((): Map<string, string> => new Map<string, string>());

vi.mock("next/headers", () => ({
	cookies: (): Promise<object> =>
		Promise.resolve({ get: (name: string): { readonly value: string } | undefined => (jar.has(name) ? { value: jar.get(name) ?? "" } : undefined) }),
}));

/** A JWT-shaped token carrying `payload` (the API verifies the signature, not this helper). */
function token(payload: object): string {
	return ["e30", Buffer.from(JSON.stringify(payload)).toString("base64url"), "signature"].join(".");
}

afterEach((): void => {
	jar.clear();
});

describe("getMerchantServerSession", () => {
	it("knows nobody without the merchant access cookie", async () => {
		await expect(getMerchantServerSession()).resolves.toEqual({ user: null, isImpersonating: false });
	});

	it("knows nobody from a cookie that does not decode", async () => {
		jar.set("merchantAccessToken", "not-a-jwt");

		await expect(getMerchantServerSession()).resolves.toEqual({ user: null, isImpersonating: false });
	});

	it("reads the member's name and email for the first paint", async () => {
		jar.set("merchantAccessToken", token({ fullName: "Ada Owner", email: "ada@example.com" }));

		await expect(getMerchantServerSession()).resolves.toEqual({ user: { name: "Ada Owner", email: "ada@example.com" }, isImpersonating: false });
	});

	it("marks an impersonation session, even when it names no one", async () => {
		jar.set("merchantAccessToken", token({ isImpersonating: true }));

		await expect(getMerchantServerSession()).resolves.toEqual({ user: null, isImpersonating: true });
	});

	it("treats a malformed impersonation claim as no impersonation", async () => {
		jar.set("merchantAccessToken", token({ fullName: "Ada Owner", email: "ada@example.com", isImpersonating: "yes" }));

		await expect(getMerchantServerSession()).resolves.toEqual({ user: { name: "Ada Owner", email: "ada@example.com" }, isImpersonating: false });
	});

	it("ignores the web app's cookie", async () => {
		jar.set("accessToken", token({ fullName: "Web Member", email: "web@example.com" }));

		await expect(getMerchantServerSession()).resolves.toEqual({ user: null, isImpersonating: false });
	});
});
