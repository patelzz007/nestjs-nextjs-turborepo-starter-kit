import { SocialSignInAttempt, socialSignInSecrets, type SocialSignInSecrets } from "@kit/social-sign-in";
import { beforeEach, describe, expect, it } from "vitest";

import { SocialReturnUrlInvalidError } from "../../domain/errors/identity.errors";
import { SOCIAL_RETURN_DENIED, SOCIAL_RETURN_EXPIRED, SocialReturnApplicationService } from "../services/social-return.application-service";
import { SocialReturnUrls } from "../services/social-return-urls";
import { anonymousActor, FixedClock, InMemoryIdentityStore, NOW } from "./fakes/identity.fakes";

const urls = new SocialReturnUrls({
	clientAppUrl: (clientType: string | undefined): string => (clientType === "merchant" ? "https://merchant.test" : "https://web.test"),
	mobileSchemes: ["starter", "exp"],
});

describe("SocialReturnUrls", () => {
	it("sends browser apps to their own callback page whatever they ask for", () => {
		expect(urls.forClient("merchant", "https://evil.example")).toBe("https://merchant.test/auth/social/callback");
		expect(urls.forClient(undefined, undefined)).toBe("https://web.test/auth/social/callback");
		expect(urls.fallback).toBe("https://web.test/auth/social/callback");
	});

	it("accepts a phone's callback deep link on an allowed scheme, Expo Go's included", () => {
		expect(urls.forClient("mobile", "starter://auth/social/callback")).toBe("starter://auth/social/callback");
		expect(urls.forClient("mobile", "exp://192.168.1.5:8081/--/auth/social/callback")).toBe("exp://192.168.1.5:8081/--/auth/social/callback");
	});

	it.each([
		["no deep link", undefined],
		["an unparsable one", "not a url"],
		["another scheme", "evil://auth/social/callback"],
		["another path", "starter://settings"],
		["a query of its own", "starter://auth/social/callback?next=x"],
		["a fragment", "starter://auth/social/callback#x"],
	])("refuses a phone's return with %s", (_case: string, requested: string | undefined) => {
		expect(() => urls.forClient("mobile", requested)).toThrow(SocialReturnUrlInvalidError);
	});
});

describe("SocialReturnApplicationService", () => {
	let store: InMemoryIdentityStore;
	let clock: FixedClock;
	let secrets: SocialSignInSecrets;

	beforeEach(async () => {
		store = new InMemoryIdentityStore();
		clock = new FixedClock();
		secrets = socialSignInSecrets();
		await store.socialAttempts.add(
			SocialSignInAttempt.start(
				{
					id: "a-1",
					provider: "APPLE",
					purpose: "SIGN_IN",
					userId: null,
					stateDigest: secrets.stateDigest,
					bindingDigest: secrets.bindingDigest,
					codeVerifier: secrets.codeVerifier,
					nonce: secrets.nonce,
					returnUrl: "starter://auth/social/callback",
				},
				NOW,
			),
		);
	});

	function destination(answer: { readonly state?: string; readonly code?: string; readonly error?: string }): Promise<string> {
		return new SocialReturnApplicationService(store.uow, urls, clock).destination(anonymousActor(), answer);
	}

	it("sends the code back to the app that started the sign-in, without consuming anything", async () => {
		await expect(destination({ state: secrets.state, code: "c/1" })).resolves.toBe(`starter://auth/social/callback?state=${secrets.state}&code=c%2F1`);
		expect(store.socialAttempts.rows.get("a-1")?.usedAt).toBeNull();
	});

	it("passes the provider's error on, and reads a missing code and error as a refusal", async () => {
		await expect(destination({ state: secrets.state, error: "server_error" })).resolves.toContain("error=server_error");
		await expect(destination({ state: secrets.state })).resolves.toContain(`error=${SOCIAL_RETURN_DENIED}`);
	});

	it("sends an unreadable, unknown or expired answer to the web app's callback page", async () => {
		const expired = `https://web.test/auth/social/callback?error=${SOCIAL_RETURN_EXPIRED}`;
		await expect(destination({})).resolves.toBe(expired);
		await expect(destination({ state: "f".repeat(64), code: "c" })).resolves.toBe(expired);
		clock.advance(11 * 60_000);
		await expect(destination({ state: secrets.state, code: "c" })).resolves.toBe(expired);
	});
});
