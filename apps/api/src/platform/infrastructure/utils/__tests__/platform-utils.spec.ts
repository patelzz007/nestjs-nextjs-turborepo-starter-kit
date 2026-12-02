import { describe, expect, it } from "vitest";

import { normalizeCaughtError, readCaughtErrorCode, readCaughtErrorMessage } from "../caught-error";
import { parseExpiryToMilliseconds, parseExpiryToSeconds } from "../expiry";
import { readFirstHeader, readQueryParam, readReplyHeader } from "../http-headers";

describe("parseExpiryToMilliseconds / parseExpiryToSeconds", () => {
	it("reads seconds, minutes, hours and days, and a bare number as minutes", () => {
		expect(["30s", "15m", "2h", "7d", "5"].map(parseExpiryToMilliseconds)).toStrictEqual([30_000, 900_000, 7_200_000, 604_800_000, 300_000]);
		expect(parseExpiryToSeconds("15m")).toBe(900);
	});

	it.each(["", "15w", "m", "-1m", "1.5h"])("refuses %j", (expiry: string) => {
		expect(() => parseExpiryToMilliseconds(expiry)).toThrow(`Invalid expiry format: "${expiry}"`);
	});
});

describe("http header readers", () => {
	it("reads the first value of a header only when it is not empty", () => {
		expect(readFirstHeader("en-GB")).toBe("en-GB");
		expect(readFirstHeader(["a", "b"])).toBe("a");
		expect(readFirstHeader(["", "b"])).toBeUndefined();
		expect(readFirstHeader([])).toBeUndefined();
		expect(readFirstHeader("")).toBeUndefined();
		expect(readFirstHeader(undefined)).toBeUndefined();
	});

	it("reads one query parameter, the first when repeated", () => {
		expect(readQueryParam({ client: ["admin", "web"], empty: "" }, "client")).toBe("admin");
		expect(readQueryParam({ client: "admin" }, "missing")).toBeUndefined();
	});

	it("reads a reply header, numeric ones as text", () => {
		expect(readReplyHeader("text/html")).toBe("text/html");
		expect(readReplyHeader(1_024)).toBe("1024");
		expect(readReplyHeader(["default-src 'self'", "img-src *"])).toBe("default-src 'self'");
		expect(readReplyHeader(undefined)).toBeUndefined();
	});
});

describe("caught-error readers", () => {
	it("turns any caught value into an Error with a readable message", () => {
		const error = new Error("boom");

		expect(normalizeCaughtError(error)).toBe(error);
		expect(normalizeCaughtError({ message: "rate limited", code: "429" }).message).toBe("rate limited");
		expect(normalizeCaughtError({ code: "E_NO_MESSAGE" }).message).toBe("Operation failed");
		expect(normalizeCaughtError({ unrelated: [1, 2] }).message).toBe('{"unrelated":[1,2]}');
		expect(normalizeCaughtError("plain text").message).toBe("plain text");
		expect(normalizeCaughtError(42).message).toBe("42");
		expect(normalizeCaughtError(null).message).toBe("null");
		expect(normalizeCaughtError(undefined).message).toBe("undefined");
	});

	it("reads the code of a Resend-like rejection, and nothing from anything else", () => {
		expect(readCaughtErrorCode({ code: "validation_error", message: "bad" })).toBe("validation_error");
		expect(readCaughtErrorCode({ code: 42 })).toBeUndefined();
		expect(readCaughtErrorCode("text")).toBeUndefined();
	});

	it("reads the message of an Error, a Resend-like rejection, or the value itself", () => {
		expect(readCaughtErrorMessage(new Error("boom"))).toBe("boom");
		expect(readCaughtErrorMessage({ message: "quota" })).toBe("quota");
		expect(readCaughtErrorMessage({ code: "only-code" })).toBe('{"code":"only-code"}');
		expect(readCaughtErrorMessage(["a", 1])).toBe('["a",1]');
		expect(readCaughtErrorMessage(undefined)).toBe("undefined");
	});
});
