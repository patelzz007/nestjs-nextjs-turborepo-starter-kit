// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { createCookieSidebarStorage } from "../storage";

function captureCookieWrites(): string[] {
	const writes: string[] = [];
	vi.spyOn(document, "cookie", "set").mockImplementation((value: string): void => {
		writes.push(value);
	});
	return writes;
}

afterEach((): void => {
	vi.restoreAllMocks();
});

describe("createCookieSidebarStorage", () => {
	it("writes a first-party cookie without Secure over http (local development)", () => {
		const writes = captureCookieWrites();

		createCookieSidebarStorage({ cookieName: "rail", maxAgeSeconds: 60 }).write(true);

		expect(writes).toEqual(["rail=true; path=/; max-age=60; SameSite=Lax"]);
	});

	it("marks the cookie Secure for an https page", () => {
		const writes = captureCookieWrites();

		createCookieSidebarStorage({ cookieName: "rail", maxAgeSeconds: 60, secure: true }).write(false);

		expect(writes).toEqual(["rail=false; path=/; max-age=60; SameSite=Lax; Secure"]);
	});

	it("reads back only true/false", () => {
		vi.spyOn(document, "cookie", "get").mockReturnValue("other=1; rail=false");

		expect(createCookieSidebarStorage({ cookieName: "rail" }).read()).toBe(false);
	});

	it("reads an open rail as true, and anything else or no cookie as nothing saved", () => {
		const cookie = vi.spyOn(document, "cookie", "get");
		const storage = createCookieSidebarStorage({ cookieName: "rail" });

		cookie.mockReturnValue("rail=true");
		expect(storage.read()).toBe(true);
		cookie.mockReturnValue("rail=maybe");
		expect(storage.read()).toBeNull();
		cookie.mockReturnValue("other=1");
		expect(storage.read()).toBeNull();
	});
});
