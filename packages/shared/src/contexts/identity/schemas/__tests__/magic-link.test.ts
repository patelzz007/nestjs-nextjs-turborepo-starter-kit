import { describe, expect, it } from "vitest";

import { MagicLinkCodeRedeemSchema, MagicLinkRedeemSchema, MagicLinkRequestResponseSchema, MagicLinkRequestSchema } from "../magic-link";
import { SignInFirstFactorSchema, TwoFactorChallengeRefPayloadSchema } from "../two-factor";

const TOKEN = "0f".repeat(32);

describe("magic-link schemas", () => {
	it("asks for a link by a canonical (lower-cased) email, nothing else", () => {
		expect(MagicLinkRequestSchema.parse({ email: "Jamie@Example.com" })).toStrictEqual({ email: "jamie@example.com" });
		expect(MagicLinkRequestSchema.safeParse({ email: "jamie@example.com", extra: true }).success).toBe(false);
		expect(MagicLinkRequestSchema.safeParse({ email: "not-an-email" }).success).toBe(false);
	});

	it("answers with a plain message", () => {
		expect(MagicLinkRequestResponseSchema.parse({ message: "sent" })).toStrictEqual({ message: "sent" });
	});

	it("redeems a 64-hex token", () => {
		expect(MagicLinkRedeemSchema.parse({ token: TOKEN })).toStrictEqual({ token: TOKEN });
		expect(MagicLinkRedeemSchema.safeParse({ token: "short" }).success).toBe(false);
	});

	it("redeems an email and a six-digit code, spaces removed", () => {
		expect(MagicLinkCodeRedeemSchema.parse({ email: "Jamie@Example.com", code: "048 213" })).toStrictEqual({ email: "jamie@example.com", code: "048213" });
		expect(MagicLinkCodeRedeemSchema.safeParse({ email: "jamie@example.com", code: "12345" }).success).toBe(false);
	});
});

describe("SignInFirstFactorSchema", () => {
	it("names the password, the magic link and social sign-in", () => {
		expect(SignInFirstFactorSchema.options).toStrictEqual(["PASSWORD", "MAGIC_LINK", "SOCIAL"]);
	});

	it("is optional on a challenge reference (absent means the password)", () => {
		const base = { sub: "u", challengeId: "0190f3b4-5d2c-7a8e-9b1c-2d3e4f5a6b7c", purpose: "LOGIN", clientType: null, deviceInfo: null, ipAddress: null };
		expect(TwoFactorChallengeRefPayloadSchema.parse(base).firstFactor).toBeUndefined();
		expect(TwoFactorChallengeRefPayloadSchema.parse({ ...base, firstFactor: "MAGIC_LINK" }).firstFactor).toBe("MAGIC_LINK");
		expect(TwoFactorChallengeRefPayloadSchema.safeParse({ ...base, firstFactor: "SMS" }).success).toBe(false);
	});
});
