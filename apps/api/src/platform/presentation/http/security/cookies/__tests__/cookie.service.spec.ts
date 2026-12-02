import { Logger } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ACCESS_TOKEN_COOKIE_NAME, type ExtendedCookieOptions, REFRESH_TOKEN_COOKIE_NAME } from "../cookie.config";
import { CookieService, type CookieWriter } from "../cookie.service";

/** The browser's per-cookie limit the service enforces. */
const COOKIE_LIMIT_BYTES = 4096;

/** A reply that records every cookie set and cleared. */
class RecordingReply implements CookieWriter {
	public readonly set: { readonly name: string; readonly value: string; readonly options: ExtendedCookieOptions }[] = [];
	public readonly cleared: { readonly name: string; readonly options: ExtendedCookieOptions }[] = [];

	public setCookie(name: string, value: string, options: ExtendedCookieOptions): void {
		this.set.push({ name, value, options });
	}

	public clearCookie(name: string, options: ExtendedCookieOptions): void {
		this.cleared.push({ name, options });
	}
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe("CookieService.setCookie", () => {
	it("sets an httpOnly, Secure, lax cookie on the whole site by default, under the caller's overrides", () => {
		const reply = new RecordingReply();

		expect(CookieService.setCookie(reply, ACCESS_TOKEN_COOKIE_NAME, "token", { secure: false })).toEqual({ success: true });
		expect(reply.set).toEqual([{ name: ACCESS_TOKEN_COOKIE_NAME, value: "token", options: { httpOnly: true, secure: false, sameSite: "lax", path: "/" } }]);
	});

	it("clears the cookie when there is no value", () => {
		const reply = new RecordingReply();

		CookieService.setCookie(reply, REFRESH_TOKEN_COOKIE_NAME, null);
		CookieService.setCookie(reply, REFRESH_TOKEN_COOKIE_NAME, undefined);

		expect(reply.cleared.map((cookie) => cookie.name)).toEqual([REFRESH_TOKEN_COOKIE_NAME, REFRESH_TOKEN_COOKIE_NAME]);
	});

	it("refuses a value larger than a browser keeps, setting nothing", () => {
		vi.spyOn(Logger.prototype, "error").mockImplementation((): void => undefined);
		const reply = new RecordingReply();

		const result = CookieService.setCookie(reply, ACCESS_TOKEN_COOKIE_NAME, "x".repeat(COOKIE_LIMIT_BYTES + 1));

		expect(result).toMatchObject({ success: false });
		expect(reply.set).toEqual([]);
	});
});
