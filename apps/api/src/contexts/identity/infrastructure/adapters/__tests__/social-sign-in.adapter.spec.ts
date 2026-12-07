import { jsonAnswer, scriptedHttpClient } from "@kit/effect/testing";
import { SocialSignInClient } from "@kit/social-sign-in";
import { describe, expect, it } from "vitest";

import { createTestTypedConfig } from "../../../../../../e2e/support/test-api-env";
import { SocialProviderUnavailableError, SocialProviderUnreachableError } from "../../../domain/errors/identity.errors";
import { socialReturnUrlsFrom, socialSignInFrom } from "../identity-settings.provider";
import { KitSocialSignInAdapter, socialRedirectUri } from "../social-sign-in.adapter";

const REDIRECT = "https://api.test/api/v1/auth/social/return";
const GITHUB = { clientId: "gh-client", clientSecret: "gh-secret", retry: { attempts: 0, baseDelayMs: 1 } };
const CODE = { code: "code-1", codeVerifier: "verifier-1", nonce: "nonce-1" };
const AUTHORIZATION = { state: "state-1", codeChallenge: "challenge-1", nonce: "nonce-1" };

/** The adapter over a GitHub-only client answering `answers`. */
function adapterWith(answers: Parameters<typeof scriptedHttpClient>[0]): { readonly adapter: KitSocialSignInAdapter; readonly urls: () => readonly string[] } {
	const scripted = scriptedHttpClient(answers);
	return {
		adapter: new KitSocialSignInAdapter(new SocialSignInClient({ github: GITHUB }, scripted.layer), REDIRECT),
		urls: () => scripted.requests.map((request) => request.url),
	};
}

describe("KitSocialSignInAdapter", () => {
	it("offers the configured providers and sends them to the one redirect URI", async () => {
		const { adapter } = adapterWith([]);

		expect(adapter.configuredProviders()).toEqual(["GITHUB"]);
		expect(new URL(adapter.authorizationUrl("GITHUB", AUTHORIZATION)).searchParams.get("redirect_uri")).toBe(REDIRECT);
		expect(() => adapter.authorizationUrl("APPLE", AUTHORIZATION)).toThrow(new SocialProviderUnavailableError("Apple"));
		await expect(adapter.profile("FACEBOOK", CODE)).rejects.toBeInstanceOf(SocialProviderUnavailableError);
		await adapter.onModuleDestroy();
	});

	it("answers the verified profile, null for a refused code, and 502 for a provider that is down", async () => {
		const ok = adapterWith([
			jsonAnswer({ access_token: "gho_1", token_type: "bearer" }),
			jsonAnswer({ id: 42, login: "jane" }),
			jsonAnswer([{ email: "jane@example.com", primary: true, verified: true }]),
		]);
		await expect(ok.adapter.profile("GITHUB", CODE)).resolves.toMatchObject({ provider: "GITHUB", subject: "42", email: "jane@example.com", emailVerified: true });

		const refused = adapterWith([jsonAnswer({ error: "bad_verification_code" })]);
		await expect(refused.adapter.profile("GITHUB", CODE)).resolves.toBeNull();

		const down = adapterWith([jsonAnswer({}, 503)]);
		await expect(down.adapter.profile("GITHUB", CODE)).rejects.toThrow(new SocialProviderUnreachableError("GitHub"));
	});

	it("rethrows anything that is neither a refusal nor a vendor failure", async () => {
		const { adapter } = adapterWith([]);
		await adapter.onModuleDestroy();

		await expect(adapter.profile("GITHUB", CODE)).rejects.toThrow();
		await expect(adapter.profile("GITHUB", CODE)).rejects.not.toBeInstanceOf(SocialProviderUnreachableError);
	});

	it("names the redirect URI under the versioned /auth prefix", () => {
		expect(socialRedirectUri("https://api.example.com")).toBe("https://api.example.com/api/v1/auth/social/return");
	});
});

describe("social sign-in settings", () => {
	it("builds the adapter and the return URLs from the validated config", async () => {
		const config = createTestTypedConfig();
		const adapter = socialSignInFrom(config);
		expect(adapter.configuredProviders()).toEqual([]);
		await adapter.onModuleDestroy();

		const urls = socialReturnUrlsFrom(config);
		expect(urls.forClient("admin", undefined)).toBe(`${config.clientApps.adminUrl}/auth/social/callback`);
		expect(urls.forClient("mobile", `${config.socialSignIn.mobileReturnSchemes.at(0) ?? ""}://auth/social/callback`)).toMatch(/:\/\/auth\/social\/callback$/u);
	});
});
