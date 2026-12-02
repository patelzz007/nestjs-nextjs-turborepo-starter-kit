import { describe, expect, it } from "vitest";

import {
	applyRotatedSetCookies,
	clearAuthCookies,
	collectSetCookies,
	extractRotatedAccessToken,
	hasRotatedAuthCookies,
	parseSetCookie,
	type RotatedCookieWriter,
} from "../proxy-refresh-cookies";

const ACCESS = "access_token";
const REFRESH = "refresh_token";
const EXPIRES = "Wed, 21 Oct 2026 07:28:00 GMT";

type WrittenCookie = [string, string, Parameters<RotatedCookieWriter["set"]>[2]];

function recordingWriter(): RotatedCookieWriter & { readonly written: WrittenCookie[] } {
	const written: WrittenCookie[] = [];
	return {
		written,
		set: (name, value, options): void => {
			written.push([name, value, options]);
		},
	};
}

describe("parseSetCookie", () => {
	it("reads every attribute the API sets on its auth cookies", () => {
		expect(parseSetCookie(`${ACCESS}=a.b=c; HttpOnly; Secure; SameSite=Strict; Path=/api; Domain=.example.test; Max-Age=900; Expires=${EXPIRES}`)).toStrictEqual({
			name: ACCESS,
			value: "a.b=c",
			httpOnly: true,
			secure: true,
			sameSite: "strict",
			path: "/api",
			domain: ".example.test",
			maxAge: 900,
			expires: new Date(EXPIRES),
		});
	});

	it("defaults to a lax, host-only session cookie on the root path", () => {
		expect(parseSetCookie("theme=dark")).toStrictEqual({
			name: "theme",
			value: "dark",
			httpOnly: false,
			secure: false,
			sameSite: "lax",
			path: "/",
			domain: null,
			maxAge: null,
			expires: null,
		});
	});

	it("keeps SameSite=None, and reads any other SameSite value as lax", () => {
		expect(parseSetCookie("a=1; SameSite=None")?.sameSite).toBe("none");
		expect(parseSetCookie("a=1; SameSite=whatever")?.sameSite).toBe("lax");
	});

	it("drops a Max-Age or Expires that is not a number or a date, and ignores unknown attributes", () => {
		expect(parseSetCookie("a=1; Max-Age=soon; Expires=never; Priority=High")).toMatchObject({ maxAge: null, expires: null });
	});

	it("refuses a header without a name", () => {
		expect(parseSetCookie("=value")).toBeNull();
		expect(parseSetCookie("no-equals-sign")).toBeNull();
	});
});

describe("collectSetCookies", () => {
	it("prefers the runtime's own split of every Set-Cookie header", () => {
		expect(collectSetCookies({ get: (): string | null => "ignored", getSetCookie: (): string[] => ["a=1", "b=2"] })).toStrictEqual(["a=1", "b=2"]);
	});

	it("falls back to splitting the combined header, and reads none from an absent or empty one", () => {
		expect(collectSetCookies({ get: (): string | null => "a=1, b=2" })).toStrictEqual(["a=1", "b=2"]);
		expect(collectSetCookies({ get: (): string | null => null })).toStrictEqual([]);
		expect(collectSetCookies({ get: (): string | null => "" })).toStrictEqual([]);
	});
});

describe("hasRotatedAuthCookies", () => {
	it("is true only when both the access and the refresh cookie were set", () => {
		expect(hasRotatedAuthCookies([`${ACCESS}=a`, "=broken", `${REFRESH}=r`], ACCESS, REFRESH)).toBe(true);
		expect(hasRotatedAuthCookies([`${ACCESS}=a`], ACCESS, REFRESH)).toBe(false);
		expect(hasRotatedAuthCookies([`${REFRESH}=r`], ACCESS, REFRESH)).toBe(false);
	});
});

describe("extractRotatedAccessToken", () => {
	it("returns the new access token, or nothing when it was not rotated", () => {
		expect(extractRotatedAccessToken([`${REFRESH}=r`, `${ACCESS}=fresh`], ACCESS)).toBe("fresh");
		expect(extractRotatedAccessToken([`${REFRESH}=r`, "=broken"], ACCESS)).toBeUndefined();
	});
});

describe("applyRotatedSetCookies", () => {
	it("writes each cookie with its attributes, passing optional ones only when the API set them", () => {
		const writer = recordingWriter();

		applyRotatedSetCookies(writer, [`${ACCESS}=a; HttpOnly; Domain=.example.test; Max-Age=60; Expires=${EXPIRES}`, "=broken", `${REFRESH}=r; Secure`]);

		expect(writer.written).toStrictEqual([
			[ACCESS, "a", { httpOnly: true, secure: false, sameSite: "lax", path: "/", domain: ".example.test", maxAge: 60, expires: new Date(EXPIRES) }],
			[REFRESH, "r", { httpOnly: false, secure: true, sameSite: "lax", path: "/" }],
		]);
	});
});

describe("clearAuthCookies", () => {
	it("expires every named cookie at once, with the defaults when no path, SameSite or domain is given", () => {
		const writer = recordingWriter();

		clearAuthCookies(writer, [ACCESS, REFRESH], { secure: true });

		expect(writer.written).toStrictEqual([
			[ACCESS, "", { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 0 }],
			[REFRESH, "", { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 0 }],
		]);
	});

	it("expires them on the cookies' own domain, path and SameSite", () => {
		const writer = recordingWriter();

		clearAuthCookies(writer, [ACCESS], { secure: false, domain: ".example.test", path: "/api", sameSite: "none" });

		expect(writer.written).toStrictEqual([[ACCESS, "", { httpOnly: true, secure: false, sameSite: "none", path: "/api", domain: ".example.test", maxAge: 0 }]]);
	});
});
