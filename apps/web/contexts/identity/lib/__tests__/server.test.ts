import { afterEach, describe, expect, it, vi } from "vitest";

import { getServerUser, hasServerAccessSession, hasServerSession } from "@/contexts/identity/lib/server";

/** The cookies the browser sent, by name. */
const jar = vi.hoisted((): Map<string, string> => new Map<string, string>());

vi.mock("next/headers", () => ({
	cookies: (): Promise<object> =>
		Promise.resolve({ get: (name: string): { readonly value: string } | undefined => (jar.has(name) ? { value: jar.get(name) ?? "" } : undefined) }),
}));

/** A JWT-shaped token carrying `payload` (the signature is not checked here: the API verifies it). */
function token(payload: object): string {
	return ["e30", Buffer.from(JSON.stringify(payload)).toString("base64url"), "signature"].join(".");
}

function sendCookies(cookies: Readonly<Record<string, string>>): void {
	for (const [name, value] of Object.entries(cookies)) {
		jar.set(name, value);
	}
}

afterEach((): void => {
	jar.clear();
});

describe("hasServerSession", () => {
	it("is true for a browser holding a refresh token, with or without an access token", async () => {
		sendCookies({ refreshToken: "refresh" });
		await expect(hasServerSession()).resolves.toBe(true);
	});

	it("is false for a visitor without a refresh token, even with a stray access token", async () => {
		sendCookies({ accessToken: token({ fullName: "Ada", email: "ada@example.com" }) });
		await expect(hasServerSession()).resolves.toBe(false);
	});
});

describe("hasServerAccessSession", () => {
	it("is true only with both tokens", async () => {
		sendCookies({ accessToken: "access", refreshToken: "refresh" });
		await expect(hasServerAccessSession()).resolves.toBe(true);
	});

	it("is false for a refresh-only session: only the proxy can rotate the cookies", async () => {
		sendCookies({ refreshToken: "refresh" });
		await expect(hasServerAccessSession()).resolves.toBe(false);
	});

	it("is false for an access token without a refresh token", async () => {
		sendCookies({ accessToken: "access" });
		await expect(hasServerAccessSession()).resolves.toBe(false);
	});
});

describe("getServerUser", () => {
	it("reads the member's name and email from the access token", async () => {
		sendCookies({ accessToken: token({ sub: "member-x", fullName: "Ada Lovelace", email: "ada@example.com" }) });

		await expect(getServerUser()).resolves.toEqual({ name: "Ada Lovelace", email: "ada@example.com" });
	});

	it("knows nobody without an access token", async () => {
		await expect(getServerUser()).resolves.toBeNull();
	});

	it("knows nobody from a token that does not decode", async () => {
		sendCookies({ accessToken: "not-a-jwt" });

		await expect(getServerUser()).resolves.toBeNull();
	});

	it("knows nobody from a token whose payload lacks the name or email", async () => {
		sendCookies({ accessToken: token({ sub: "member-x", email: "ada@example.com" }) });

		await expect(getServerUser()).resolves.toBeNull();
	});
});
