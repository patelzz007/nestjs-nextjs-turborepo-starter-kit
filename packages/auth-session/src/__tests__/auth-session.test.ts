import jwt from "jsonwebtoken";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
	expiryToMilliseconds,
	expiryToSeconds,
	JwtCodec,
	REVOKED_SESSION_LOOKBACK_MARGIN_MS,
	revokedSessionLookbackMs,
	SIGNATURE_OR_FORMAT_FAILED,
	tokenRevocationOf,
	type AccountTokenState,
} from "../index";

const ClaimsSchema = z.object({ sub: z.string(), tokenVersion: z.number().int() });
const SECRET = "test-secret-of-sufficient-length";

describe("JwtCodec", () => {
	const codec = new JwtCodec(ClaimsSchema, SECRET);

	it("signs claims and verifies them back, with iat and exp added", async () => {
		const token = await codec.sign({ sub: "u1", tokenVersion: 2 }, 900);
		await expect(codec.verify(token)).resolves.toStrictEqual({ kind: "valid", payload: { sub: "u1", tokenVersion: 2 } });
		const decoded = z.object({ iat: z.number(), exp: z.number() }).parse(jwt.decode(token));
		expect(decoded.exp - decoded.iat).toBe(900);
	});

	it("answers expired for a token past its exp", async () => {
		const token = jwt.sign({ sub: "u1", tokenVersion: 1, exp: Math.floor(Date.now() / 1000) - 10 }, SECRET);
		await expect(codec.verify(token)).resolves.toStrictEqual({ kind: "expired" });
	});

	it("answers invalid for another secret, a malformed token, and claims that do not fit", async () => {
		const foreign = await new JwtCodec(ClaimsSchema, "another-secret-of-sufficient-length").sign({ sub: "u1", tokenVersion: 1 }, 60);
		await expect(codec.verify(foreign)).resolves.toStrictEqual({ kind: "invalid", cause: "signature", reason: SIGNATURE_OR_FORMAT_FAILED });
		await expect(codec.verify("not.a.token")).resolves.toStrictEqual({ kind: "invalid", cause: "signature", reason: SIGNATURE_OR_FORMAT_FAILED });
		const misfit = await codec.verify(jwt.sign({ sub: "u1" }, SECRET, { expiresIn: 60 }));
		expect(misfit.kind === "invalid" ? misfit.cause : misfit.kind).toBe("claims");
		expect(misfit.kind === "invalid" && misfit.reason.includes("tokenVersion")).toBe(true);
	});
});

describe("tokenRevocationOf", () => {
	const STATE: AccountTokenState = { tokenVersion: 3, isActive: true, isDeleted: false, revokedSessionIds: new Set(["s-revoked"]) };

	it.each([
		{ label: "a current token", state: STATE, claims: { tokenVersion: 3, sessionId: "s-1" }, verdict: "valid" },
		{ label: "a token without a session", state: STATE, claims: { tokenVersion: 3 }, verdict: "valid" },
		{ label: "a deleted account", state: { ...STATE, isDeleted: true, isActive: false }, claims: { tokenVersion: 3 }, verdict: "account-deleted" },
		{ label: "an inactive account", state: { ...STATE, isActive: false }, claims: { tokenVersion: 3 }, verdict: "account-inactive" },
		{ label: "a stale token version", state: STATE, claims: { tokenVersion: 2, sessionId: "s-revoked" }, verdict: "token-version-mismatch" },
		{ label: "a revoked session", state: STATE, claims: { tokenVersion: 3, sessionId: "s-revoked" }, verdict: "session-revoked" },
	])("answers $verdict for $label", ({ state, claims, verdict }) => {
		expect(tokenRevocationOf(state, claims)).toBe(verdict);
	});

	it("looks back over the access lifetime plus a margin", () => {
		expect(revokedSessionLookbackMs(900_000)).toBe(900_000 + REVOKED_SESSION_LOOKBACK_MARGIN_MS);
		expect(revokedSessionLookbackMs(900_000, 0)).toBe(900_000);
	});
});

describe("expiry", () => {
	it.each([
		["30s", 30_000],
		["15m", 900_000],
		["15", 900_000],
		["1h", 3_600_000],
		["7d", 604_800_000],
	])("reads %s as %i ms", (expiry: string, ms: number) => {
		expect(expiryToMilliseconds(expiry)).toBe(ms);
	});

	it("reads seconds for a JWT", () => {
		expect(expiryToSeconds("15m")).toBe(900);
	});

	it.each(["", "15w", "m", "-1m", "1.5h", "15 minutes"])("refuses %j", (expiry: string) => {
		expect(() => expiryToMilliseconds(expiry)).toThrow(`Invalid expiry format: "${expiry}"`);
	});
});
