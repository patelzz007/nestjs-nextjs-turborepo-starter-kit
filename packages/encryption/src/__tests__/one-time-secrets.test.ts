import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { isTokenDigest, numericCode, ONE_TIME_TOKEN_BYTES, randomToken, secureEquals, tokenDigest } from "../index";

describe("one-time secrets", () => {
	it("draws a random token of the asked size in hex, a fresh one each time", () => {
		expect(randomToken()).toMatch(new RegExp(`^[0-9a-f]{${String(ONE_TIME_TOKEN_BYTES * 2)}}$`, "u"));
		expect(randomToken(16)).toHaveLength(32);
		expect(randomToken()).not.toBe(randomToken());
	});

	it("digests a secret with SHA-256 and recognises the digest form", () => {
		const digest = tokenDigest("secret");
		expect(digest).toBe(createHash("sha256").update("secret").digest("hex"));
		expect([isTokenDigest(digest), isTokenDigest("$2b$10$bcrypt-hash"), isTokenDigest(digest.toUpperCase())]).toStrictEqual([true, false, false]);
	});

	it("compares in constant time, whatever the lengths", () => {
		expect([secureEquals("a", "a"), secureEquals("a", "b"), secureEquals("a", "a-longer")]).toStrictEqual([true, false, false]);
	});

	it("draws numeric codes of the asked length, leading zeros included", () => {
		const codes = Array.from({ length: 50 }, (): string => numericCode(6));
		expect(codes.every((code: string): boolean => /^\d{6}$/u.test(code))).toBe(true);
		expect(numericCode(0)).toBe("");
	});
});
