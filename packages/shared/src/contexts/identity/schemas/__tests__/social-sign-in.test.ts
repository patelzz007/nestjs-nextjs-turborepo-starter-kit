import { describe, expect, it } from "vitest";

import {
	LinkedSocialIdentityListSchema,
	SOCIAL_CALLBACK_PATH,
	SOCIAL_PROVIDER_NAMES,
	SOCIAL_PROVIDERS,
	SocialCompleteSchema,
	SocialIdentityPathSchema,
	SocialProvidersResponseSchema,
	SocialStartResponseSchema,
	SocialStartSchema,
} from "../social-sign-in";

const SECRET = "a".repeat(64);

describe("social sign-in contracts", () => {
	it("offers the kit's five providers and names the callback path", () => {
		expect(SOCIAL_PROVIDERS).toEqual(["GOOGLE", "APPLE", "MICROSOFT", "GITHUB", "FACEBOOK"]);
		expect(SOCIAL_CALLBACK_PATH).toBe("auth/social/callback");
		expect(SocialProvidersResponseSchema.parse({ providers: ["GITHUB"] })).toEqual({ providers: ["GITHUB"] });
		expect(SocialProvidersResponseSchema.safeParse({ providers: ["TWITTER"] }).success).toBe(false);
	});

	it("names every provider for people, in the providers' order", () => {
		expect(Object.keys(SOCIAL_PROVIDER_NAMES)).toEqual(SOCIAL_PROVIDERS);
		expect(SOCIAL_PROVIDER_NAMES.GITHUB).toBe("GitHub");
	});

	it("starts with a provider and, from a phone, its return URL; nothing else", () => {
		expect(SocialStartSchema.parse({ provider: "GOOGLE" })).toEqual({ provider: "GOOGLE" });
		expect(SocialStartSchema.parse({ provider: "APPLE", returnUrl: "starter://auth/social/callback" })).toEqual({
			provider: "APPLE",
			returnUrl: "starter://auth/social/callback",
		});
		expect(SocialStartSchema.safeParse({ provider: "GOOGLE", extra: true }).success).toBe(false);
		expect(SocialStartSchema.safeParse({ provider: "GOOGLE", returnUrl: "x".repeat(2049) }).success).toBe(false);
		expect(SocialStartResponseSchema.parse({ authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth?x=1", binding: SECRET }).binding).toBe(SECRET);
		expect(SocialStartResponseSchema.safeParse({ authorizationUrl: "not a url", binding: SECRET }).success).toBe(false);
	});

	it("completes with the state, the code and the kept binding", () => {
		expect(SocialCompleteSchema.parse({ state: SECRET, code: "4/0Ab", binding: SECRET })).toEqual({ state: SECRET, code: "4/0Ab", binding: SECRET });
		expect(SocialCompleteSchema.safeParse({ state: SECRET, code: "", binding: SECRET }).success).toBe(false);
		expect(SocialCompleteSchema.safeParse({ state: "short", code: "c", binding: SECRET }).success).toBe(false);
	});

	it("lists linked identities and unlinks one by id", () => {
		const identity = { id: "0190f3b4-5d2c-7a8e-9b1c-2d3e4f5a6b7c", provider: "GITHUB", email: null, displayName: "ada", linkedAt: 1, lastSignInAt: null };
		expect(LinkedSocialIdentityListSchema.parse({ identities: [identity] }).identities).toHaveLength(1);
		expect(SocialIdentityPathSchema.parse({ identityId: identity.id })).toEqual({ identityId: identity.id });
		expect(SocialIdentityPathSchema.safeParse({ identityId: "nope" }).success).toBe(false);
	});
});
