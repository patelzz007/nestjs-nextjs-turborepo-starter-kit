import { jsonAnswer, scriptedHttpClient, type RecordedRequest, type ScriptedAnswer } from "@kit/effect/testing";
import type { Schema } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
	APPLE_JWKS_URL,
	APPLE_REVOKE_URL,
	APPLE_TOKEN_URL,
	GOOGLE_JWKS_URL,
	GOOGLE_REVOKE_URL,
	GOOGLE_TOKEN_URL,
	GOOGLE_USERINFO_URL,
	KEY_SET_TTL_MS,
	MAX_ID_TOKEN_LENGTH,
	MICROSOFT_USERINFO_URL,
	SocialProviderNotConfiguredError,
	SocialSignInClient,
	SocialSignInRejected,
	type SocialCodeExchange,
	type SocialSignInClientOptions,
} from "../index";
import { ecKey, expectRefusal, keySetAnswer, nowSeconds, rsaKey, signedRawToken, signedToken, unverified, withoutClaims, type TestKey } from "./test-keys";

const NO_RETRY = { retry: { attempts: 0, baseDelayMs: 1 } };
const GOOGLE = { clientId: "google-client", clientSecret: "google-secret", ...NO_RETRY };
const TENANT = "11111111-2222-3333-4444-555555555555";
const MICROSOFT = { clientId: "ms-client", clientSecret: "ms-secret", ...NO_RETRY };
const EXCHANGE: SocialCodeExchange = { code: "code-1", codeVerifier: "verifier-1", redirectUri: "https://api.test/auth/social/return", nonce: "nonce-1" };
const AUTHORIZATION = { redirectUri: EXCHANGE.redirectUri, state: "state-1", codeChallenge: "challenge-1", nonce: "nonce-1" };

type Claims = Readonly<Record<string, typeof Schema.Json.Type>>;

const KEY = rsaKey("key-1");
const APPLE_TEAM_KEY = ecKey("APPLEKEY1");

/** A client over scripted answers, and the requests it sent. */
function clientWith(
	options: SocialSignInClientOptions,
	answers: readonly ScriptedAnswer[],
): { readonly client: SocialSignInClient; readonly requests: readonly RecordedRequest[] } {
	const scripted = scriptedHttpClient(answers);
	return { client: new SocialSignInClient(options, scripted.layer), requests: scripted.requests };
}

/** Google's claims for a fresh token, with `overrides`. */
function googleClaims(overrides: Readonly<Record<string, typeof Schema.Json.Type>> = {}): Claims {
	const now = nowSeconds();
	return {
		iss: "https://accounts.google.com",
		aud: "google-client",
		sub: "g-1",
		iat: now,
		exp: now + 3600,
		nonce: "nonce-1",
		email: "ada@example.com",
		email_verified: true,
		name: "Ada",
		picture: "https://p/ada",
		...overrides,
	};
}

/** The token endpoint's answer carrying `idToken`. */
function tokenAnswer(idToken: string | null): ScriptedAnswer {
	return jsonAnswer(idToken === null ? { access_token: "at", token_type: "Bearer" } : { access_token: "at", token_type: "Bearer", expires_in: 3599, id_token: idToken });
}

/** A Google sign-in whose token is signed by `key` with `claims`; the answers it needs. */
async function googleAnswers(claims: Claims, key: TestKey = KEY): Promise<readonly ScriptedAnswer[]> {
	return [tokenAnswer(await signedToken(key, claims)), keySetAnswer(key)];
}

/** The form body of a recorded request. */
function formOf(request: RecordedRequest | undefined): Readonly<Record<string, string>> {
	return Object.fromEntries(new URLSearchParams(request?.body ?? ""));
}

afterEach(() => {
	vi.useRealTimers();
});

describe("SocialSignInClient", () => {
	it("lists only the configured providers, in button order, and refuses the others", async () => {
		const { client } = clientWith({ github: { clientId: "c", clientSecret: "s" }, google: GOOGLE }, []);
		expect(client.configured).toEqual(["GOOGLE", "GITHUB"]);
		expect(client.apis.apple).toBeNull();
		expect(() => client.provider("APPLE")).toThrow(SocialProviderNotConfiguredError);
		expect(() => client.authorizationUrl("FACEBOOK", AUTHORIZATION)).toThrow("Sign-in with FACEBOOK is not configured.");
		await client.dispose();
	});

	it("builds the production transport when none is given", async () => {
		const client = new SocialSignInClient({});
		expect(client.configured).toEqual([]);
		await client.dispose();
	});
});

describe("Google", () => {
	it("sends the person to Google with PKCE, state, nonce and the account chooser", () => {
		const { client } = clientWith({ google: GOOGLE }, []);
		const url = new URL(client.authorizationUrl("GOOGLE", { ...AUTHORIZATION, loginHint: "ada@example.com" }));
		expect(`${url.origin}${url.pathname}`).toBe("https://accounts.google.com/o/oauth2/v2/auth");
		expect(Object.fromEntries(url.searchParams)).toEqual({
			client_id: "google-client",
			redirect_uri: EXCHANGE.redirectUri,
			response_type: "code",
			scope: "openid email profile",
			state: "state-1",
			nonce: "nonce-1",
			code_challenge: "challenge-1",
			code_challenge_method: "S256",
			login_hint: "ada@example.com",
			prompt: "select_account",
		});
		expect(client.provider("GOOGLE").returnsByFormPost).toBe(false);
	});

	it("exchanges the code, verifies the ID token against Google's keys and reads the profile", async () => {
		const { client, requests } = clientWith({ google: GOOGLE }, await googleAnswers(googleClaims()));
		await expect(client.profile("GOOGLE", EXCHANGE)).resolves.toEqual({
			provider: "GOOGLE",
			subject: "g-1",
			email: "ada@example.com",
			emailVerified: true,
			name: "Ada",
			pictureUrl: "https://p/ada",
		});
		const [token, keys] = requests;
		expect(token).toMatchObject({ method: "POST", url: GOOGLE_TOKEN_URL });
		expect(formOf(token)).toEqual({
			grant_type: "authorization_code",
			code: "code-1",
			redirect_uri: EXCHANGE.redirectUri,
			code_verifier: "verifier-1",
			client_id: "google-client",
			client_secret: "google-secret",
		});
		expect(keys).toMatchObject({ method: "GET", url: GOOGLE_JWKS_URL });
	});

	it("reuses the fetched keys for an hour, then fetches them again", async () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		const later = nowSeconds() + KEY_SET_TTL_MS / 1000 + 1;
		const { client, requests } = clientWith({ google: GOOGLE }, [
			...(await googleAnswers(googleClaims())),
			tokenAnswer(await signedToken(KEY, googleClaims({ sub: "g-2" }))),
			tokenAnswer(await signedToken(KEY, googleClaims({ sub: "g-3", iat: later, exp: later + 3600 }))),
			keySetAnswer(KEY),
		]);
		await client.profile("GOOGLE", EXCHANGE);
		await expect(client.profile("GOOGLE", EXCHANGE)).resolves.toMatchObject({ subject: "g-2" });
		vi.setSystemTime(Date.now() + KEY_SET_TTL_MS + 1000);
		await expect(client.profile("GOOGLE", EXCHANGE)).resolves.toMatchObject({ subject: "g-3" });
		expect(requests.map((request: RecordedRequest) => request.url)).toEqual([GOOGLE_TOKEN_URL, GOOGLE_JWKS_URL, GOOGLE_TOKEN_URL, GOOGLE_TOKEN_URL, GOOGLE_JWKS_URL]);
	});

	it("follows a key rotation: an unknown key id fetches the keys again (at most once a minute)", async () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		const rotated = rsaKey("key-2");
		const { client, requests } = clientWith({ google: GOOGLE }, [
			...(await googleAnswers(googleClaims())),
			tokenAnswer(await signedToken(rotated, googleClaims())),
			tokenAnswer(await signedToken(rotated, googleClaims())),
			keySetAnswer(KEY, rotated),
		]);
		await client.profile("GOOGLE", EXCHANGE);
		// Within the cooldown the cached keys are used again, and the token's key is not among them.
		await expectRefusal(client.profile("GOOGLE", EXCHANGE), "ID_TOKEN_INVALID", "no published key");
		vi.setSystemTime(Date.now() + 2 * 60_000);
		await expect(client.profile("GOOGLE", EXCHANGE)).resolves.toMatchObject({ subject: "g-1" });
		expect(requests.map((request: RecordedRequest) => request.url)).toEqual([GOOGLE_TOKEN_URL, GOOGLE_JWKS_URL, GOOGLE_TOKEN_URL, GOOGLE_TOKEN_URL, GOOGLE_JWKS_URL]);
	});

	it("reports an unverified or missing email as unverified", async () => {
		const unverifiedEmail = clientWith({ google: GOOGLE }, await googleAnswers(googleClaims({ email_verified: false })));
		await expect(unverifiedEmail.client.profile("GOOGLE", EXCHANGE)).resolves.toMatchObject({ email: "ada@example.com", emailVerified: false });
		const noEmail = clientWith({ google: GOOGLE }, await googleAnswers(withoutClaims(googleClaims(), "email", "name", "picture")));
		await expect(noEmail.client.profile("GOOGLE", EXCHANGE)).resolves.toEqual({
			provider: "GOOGLE",
			subject: "g-1",
			email: null,
			emailVerified: false,
			name: null,
			pictureUrl: null,
		});
	});

	it("admits only the configured Workspace domain", async () => {
		const options = { google: { ...GOOGLE, hostedDomain: "example.com" } };
		const url = new URL(clientWith(options, []).client.authorizationUrl("GOOGLE", AUTHORIZATION));
		expect(url.searchParams.get("hd")).toBe("example.com");
		const inside = clientWith(options, await googleAnswers(googleClaims({ hd: "example.com" })));
		await expect(inside.client.profile("GOOGLE", EXCHANGE)).resolves.toMatchObject({ subject: "g-1" });
		const outside = clientWith(options, await googleAnswers(googleClaims({ hd: "other.com" })));
		await expect(outside.client.profile("GOOGLE", EXCHANGE)).rejects.toMatchObject({ rejection: "HOSTED_DOMAIN_MISMATCH" });
	});

	it.each([
		["another sign-in's nonce", { nonce: "nonce-2" }, "NONCE_MISMATCH"],
		["another client's audience", { aud: "someone-else" }, "ID_TOKEN_INVALID"],
		["another issuer", { iss: "https://evil.example" }, "ID_TOKEN_INVALID"],
		["an expired token", { exp: nowSeconds() - 3600, iat: nowSeconds() - 7200 }, "ID_TOKEN_INVALID"],
		["an empty subject", { sub: "" }, "CLAIMS_INVALID"],
	])("refuses a token with %s", async (_case: string, overrides: Readonly<Record<string, typeof Schema.Json.Type>>, rejection: string) => {
		const { client } = clientWith({ google: GOOGLE }, await googleAnswers(googleClaims(overrides)));
		const failure = client.profile("GOOGLE", EXCHANGE);
		await expect(failure).rejects.toBeInstanceOf(SocialSignInRejected);
		await expect(failure).rejects.toMatchObject({ rejection, code: "SOCIAL_SIGN_IN_REJECTED" });
	});

	it("refuses a token whose registered claims are malformed, and one without a nonce", async () => {
		const malformed = await signedRawToken(KEY, JSON.stringify({ ...googleClaims(), exp: "soon" }));
		const bad = clientWith({ google: GOOGLE }, [tokenAnswer(malformed), keySetAnswer(KEY)]);
		await expect(bad.client.profile("GOOGLE", EXCHANGE)).rejects.toMatchObject({ rejection: "ID_TOKEN_INVALID" });
		const replay = clientWith({ google: GOOGLE }, await googleAnswers(withoutClaims(googleClaims(), "nonce")));
		await expect(replay.client.profile("GOOGLE", EXCHANGE)).rejects.toMatchObject({ rejection: "CLAIMS_INVALID" });
	});

	it("refuses a token signed by a key Google does not publish", async () => {
		const forger = rsaKey("key-1");
		const { client } = clientWith({ google: GOOGLE }, [tokenAnswer(await signedToken(forger, googleClaims())), keySetAnswer(KEY)]);
		await expect(client.profile("GOOGLE", EXCHANGE)).rejects.toMatchObject({ rejection: "ID_TOKEN_INVALID" });
	});

	it("refuses an answer without an ID token, and an oversized one before fetching keys", async () => {
		const none = clientWith({ google: GOOGLE }, [tokenAnswer(null)]);
		await expectRefusal(none.client.profile("GOOGLE", EXCHANGE), "ID_TOKEN_INVALID", "no ID token");
		const huge = clientWith({ google: GOOGLE }, [tokenAnswer("x".repeat(MAX_ID_TOKEN_LENGTH + 1))]);
		await expectRefusal(huge.client.profile("GOOGLE", EXCHANGE), "ID_TOKEN_INVALID", "too long");
		expect(huge.requests).toHaveLength(1);
	});

	it("treats a refused code as a refusal and an outage or bad key set as a vendor failure", async () => {
		const refused = clientWith({ google: GOOGLE }, [jsonAnswer({ error: "invalid_grant" }, 400)]);
		await expect(refused.client.profile("GOOGLE", EXCHANGE)).rejects.toMatchObject({ rejection: "CODE_REJECTED" });
		const down = clientWith({ google: GOOGLE }, [jsonAnswer({}, 503)]);
		await expect(down.client.profile("GOOGLE", EXCHANGE)).rejects.toMatchObject({ code: "VENDOR_UNAVAILABLE" });
		const badKeys = clientWith({ google: GOOGLE }, [tokenAnswer(await signedToken(KEY, googleClaims())), jsonAnswer({ keys: "none" })]);
		await expect(badKeys.client.profile("GOOGLE", EXCHANGE)).rejects.toMatchObject({ code: "VENDOR_RESPONSE_INVALID" });
	});

	it("reads UserInfo, refreshes and revokes", async () => {
		const { client, requests } = clientWith({ google: GOOGLE }, [
			jsonAnswer({ sub: "g-1", email: "ada@example.com", email_verified: true }),
			jsonAnswer({ access_token: "at-2", token_type: "Bearer", expires_in: 3599 }),
			{ kind: "response", status: 200, body: "" },
		]);
		const { google } = client.apis;
		expect(google).not.toBeNull();
		if (google === null) {
			return;
		}
		await expect(client.run(google.userInfo("at"))).resolves.toEqual({ sub: "g-1", email: "ada@example.com", email_verified: true });
		await expect(client.run(google.refreshAccessToken("rt"))).resolves.toMatchObject({ access_token: "at-2" });
		await expect(client.run(google.revokeToken("rt"))).resolves.toBeUndefined();
		const [userInfo, refresh, revoke] = requests;
		expect(userInfo).toMatchObject({ method: "GET", url: GOOGLE_USERINFO_URL, headers: { authorization: "Bearer at" } });
		expect(formOf(refresh)).toEqual({ grant_type: "refresh_token", refresh_token: "rt", client_id: "google-client", client_secret: "google-secret" });
		expect(revoke).toMatchObject({ method: "POST", url: GOOGLE_REVOKE_URL, body: "token=rt" });
	});
});

describe("Microsoft", () => {
	const issuerOf = (tid: string): string => `https://login.microsoftonline.com/${tid}/v2.0`;

	/** Microsoft's claims for a fresh token, with `overrides`. */
	function microsoftClaims(overrides: Readonly<Record<string, typeof Schema.Json.Type>> = {}): Claims {
		const now = nowSeconds();
		return {
			iss: issuerOf(TENANT),
			tid: TENANT,
			aud: "ms-client",
			sub: "ms-1",
			iat: now,
			exp: now + 3600,
			nonce: "nonce-1",
			email: "ada@contoso.com",
			name: "Ada",
			...overrides,
		};
	}

	/** The answers of a Microsoft sign-in with `claims`. */
	async function microsoftAnswers(claims: Claims): Promise<readonly ScriptedAnswer[]> {
		return [tokenAnswer(await signedToken(KEY, claims)), keySetAnswer(KEY)];
	}

	it("uses the authority's endpoints, the account picker and a query response", async () => {
		const { client, requests } = clientWith({ microsoft: MICROSOFT }, await microsoftAnswers(microsoftClaims({ xms_edov: true })));
		const url = new URL(client.authorizationUrl("MICROSOFT", AUTHORIZATION));
		expect(`${url.origin}${url.pathname}`).toBe("https://login.microsoftonline.com/common/oauth2/v2.0/authorize");
		expect(url.searchParams.get("prompt")).toBe("select_account");
		expect(url.searchParams.get("response_mode")).toBe("query");
		await expect(client.profile("MICROSOFT", EXCHANGE)).resolves.toEqual({
			provider: "MICROSOFT",
			subject: "ms-1",
			email: "ada@contoso.com",
			emailVerified: true,
			name: "Ada",
			pictureUrl: null,
		});
		expect(requests.map((request: RecordedRequest) => request.url)).toEqual([
			"https://login.microsoftonline.com/common/oauth2/v2.0/token",
			"https://login.microsoftonline.com/common/discovery/v2.0/keys",
		]);
		expect(formOf(requests.at(0))).toMatchObject({ client_id: "ms-client", client_secret: "ms-secret" });
	});

	it("treats an email without xms_edov as unverified, and no email as none", async () => {
		const plain = clientWith({ microsoft: MICROSOFT }, await microsoftAnswers(microsoftClaims()));
		await expect(plain.client.profile("MICROSOFT", EXCHANGE)).resolves.toMatchObject({ email: "ada@contoso.com", emailVerified: false });
		const none = clientWith({ microsoft: MICROSOFT }, await microsoftAnswers(withoutClaims(microsoftClaims({ xms_edov: true }), "email", "name")));
		await expect(none.client.profile("MICROSOFT", EXCHANGE)).resolves.toMatchObject({ email: null, emailVerified: false, name: null });
	});

	it("checks the issuer against the token's tenant, and a fixed tenant against the token's", async () => {
		const forged = clientWith({ microsoft: MICROSOFT }, await microsoftAnswers(microsoftClaims({ iss: issuerOf("99999999-0000-0000-0000-000000000000") })));
		await expect(forged.client.profile("MICROSOFT", EXCHANGE)).rejects.toMatchObject({ rejection: "ISSUER_MISMATCH" });
		const missing = clientWith({ microsoft: MICROSOFT }, await microsoftAnswers(withoutClaims(microsoftClaims(), "tid")));
		await expectRefusal(missing.client.profile("MICROSOFT", EXCHANGE), "ISSUER_MISMATCH", "no tenant");
		const fixed = { microsoft: { ...MICROSOFT, tenant: "aaaaaaaa-0000-0000-0000-000000000000" } };
		const stranger = clientWith(fixed, await microsoftAnswers(microsoftClaims()));
		await expectRefusal(stranger.client.profile("MICROSOFT", EXCHANGE), "ISSUER_MISMATCH", "is not aaaaaaaa");
		const own = { microsoft: { ...MICROSOFT, tenant: TENANT } };
		const member = clientWith(own, await microsoftAnswers(microsoftClaims()));
		await expect(member.client.profile("MICROSOFT", EXCHANGE)).resolves.toMatchObject({ subject: "ms-1" });
	});

	it("reads UserInfo and builds the sign-out URL", async () => {
		const { client, requests } = clientWith({ microsoft: MICROSOFT }, [jsonAnswer({ sub: "ms-1", name: "Ada" })]);
		const { microsoft } = client.apis;
		expect(microsoft).not.toBeNull();
		if (microsoft === null) {
			return;
		}
		await expect(client.run(microsoft.userInfo("at"))).resolves.toEqual({ sub: "ms-1", name: "Ada" });
		expect(requests.at(0)).toMatchObject({ url: MICROSOFT_USERINFO_URL, headers: { authorization: "Bearer at" } });
		expect(microsoft.signOutUrl("https://app/")).toBe("https://login.microsoftonline.com/common/oauth2/v2.0/logout?post_logout_redirect_uri=https%3A%2F%2Fapp%2F");
	});
});

describe("Apple", () => {
	const APPLE = { clientId: "com.example.web", teamId: "TEAM123456", keyId: APPLE_TEAM_KEY.kid, privateKey: APPLE_TEAM_KEY.pem, ...NO_RETRY };

	/** Apple's claims for a fresh token, with `overrides`. */
	function appleClaims(overrides: Readonly<Record<string, typeof Schema.Json.Type>> = {}): Claims {
		const now = nowSeconds();
		return {
			iss: "https://appleid.apple.com",
			aud: "com.example.web",
			sub: "000123.abc",
			iat: now,
			exp: now + 600,
			nonce: "nonce-1",
			email: "x@privaterelay.appleid.com",
			email_verified: "true",
			is_private_email: "true",
			...overrides,
		};
	}

	it("asks for name and email by form post, and signs a fresh client secret for the token request", async () => {
		const { client, requests } = clientWith({ apple: APPLE }, [tokenAnswer(await signedToken(KEY, appleClaims())), keySetAnswer(KEY)]);
		const url = new URL(client.authorizationUrl("APPLE", AUTHORIZATION));
		expect(url.searchParams.get("scope")).toBe("name email");
		expect(url.searchParams.get("response_mode")).toBe("form_post");
		expect(client.provider("APPLE").returnsByFormPost).toBe(true);
		await expect(client.profile("APPLE", EXCHANGE)).resolves.toEqual({
			provider: "APPLE",
			subject: "000123.abc",
			email: "x@privaterelay.appleid.com",
			emailVerified: true,
			name: null,
			pictureUrl: null,
		});
		expect(requests.map((request: RecordedRequest) => request.url)).toEqual([APPLE_TOKEN_URL, APPLE_JWKS_URL]);
		const secret = formOf(requests.at(0)).client_secret ?? "";
		const { header, claims } = await unverified(secret);
		expect(header).toEqual({ kid: "APPLEKEY1", alg: "ES256" });
		expect(claims).toMatchObject({ iss: "TEAM123456", sub: "com.example.web", aud: "https://appleid.apple.com" });
		expect(Number(claims.exp) - Number(claims.iat)).toBe(300);
	});

	it("reads Apple's boolean claims in both forms", async () => {
		const booleans = clientWith({ apple: APPLE }, [tokenAnswer(await signedToken(KEY, appleClaims({ email_verified: false, is_private_email: false }))), keySetAnswer(KEY)]);
		await expect(booleans.client.profile("APPLE", EXCHANGE)).resolves.toMatchObject({ emailVerified: false });
		const noEmail = clientWith({ apple: APPLE }, [tokenAnswer(await signedToken(KEY, withoutClaims(appleClaims(), "email"))), keySetAnswer(KEY)]);
		await expect(noEmail.client.profile("APPLE", EXCHANGE)).resolves.toMatchObject({ email: null, emailVerified: false });
	});

	it("revokes a token with a signed client secret", async () => {
		const { client, requests } = clientWith({ apple: APPLE }, [{ kind: "response", status: 200, body: "" }]);
		const { apple } = client.apis;
		expect(apple).not.toBeNull();
		if (apple === null) {
			return;
		}
		await expect(client.run(apple.revokeToken("rt", "refresh_token"))).resolves.toBeUndefined();
		expect(requests.at(0)?.url).toBe(APPLE_REVOKE_URL);
		expect(formOf(requests.at(0))).toMatchObject({ client_id: "com.example.web", token: "rt", token_type_hint: "refresh_token" });
	});

	it("refuses to sign with a key that is not a P-256 private key", async () => {
		const { client } = clientWith({ apple: { ...APPLE, privateKey: "-----BEGIN PRIVATE KEY-----\nnope\n-----END PRIVATE KEY-----" } }, []);
		const { apple } = client.apis;
		expect(apple).not.toBeNull();
		if (apple === null) {
			return;
		}
		await expect(client.run(apple.clientSecret())).rejects.toMatchObject({ rejection: "CLIENT_SECRET_UNSIGNABLE" });
		await expect(client.profile("APPLE", EXCHANGE)).rejects.toMatchObject({ rejection: "CLIENT_SECRET_UNSIGNABLE" });
	});
});
