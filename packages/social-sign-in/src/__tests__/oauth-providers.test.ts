import { createHmac } from "node:crypto";

import { jsonAnswer, scriptedHttpClient, type RecordedRequest, type ScriptedAnswer } from "@kit/effect/testing";
import { describe, expect, it } from "vitest";

import {
	FACEBOOK_GRAPH_BASE_URL,
	GITHUB_API_BASE_URL,
	GITHUB_API_VERSION,
	GITHUB_TOKEN_URL,
	SocialSignInClient,
	type FacebookSignIn,
	type GitHubSignIn,
	type SocialCodeExchange,
	type SocialSignInClientOptions,
} from "../index";
import { expectRefusal } from "./test-keys";

const NO_RETRY = { retry: { attempts: 0, baseDelayMs: 1 } };
const GITHUB = { clientId: "gh-client", clientSecret: "gh-secret", ...NO_RETRY };
const FACEBOOK = { appId: "fb-app", appSecret: "fb-secret", ...NO_RETRY };
const EXCHANGE: SocialCodeExchange = { code: "code-1", codeVerifier: "verifier-1", redirectUri: "https://api.test/auth/social/return", nonce: "nonce-1" };
const AUTHORIZATION = { redirectUri: EXCHANGE.redirectUri, state: "state-1", codeChallenge: "challenge-1", nonce: "nonce-1" };
const TOKEN = { access_token: "gho_1", token_type: "bearer", scope: "read:user,user:email" };
const USER = { id: 42, login: "ada", name: "Ada Lovelace", avatar_url: "https://avatars/42" };
const EMPTY: ScriptedAnswer = { kind: "response", status: 204, body: "" };

/** A client over scripted answers, and the requests it sent. */
function clientWith(
	options: SocialSignInClientOptions,
	answers: readonly ScriptedAnswer[],
): { readonly client: SocialSignInClient; readonly requests: readonly RecordedRequest[] } {
	const scripted = scriptedHttpClient(answers);
	return { client: new SocialSignInClient(options, scripted.layer), requests: scripted.requests };
}

/** The configured GitHub API of a client (the test fails when it is missing). */
function githubOf(client: SocialSignInClient): GitHubSignIn {
	const { github } = client.apis;
	if (github === null) {
		throw new Error("GitHub is not configured");
	}
	return github;
}

/** The configured Facebook API of a client. */
function facebookOf(client: SocialSignInClient): FacebookSignIn {
	const { facebook } = client.apis;
	if (facebook === null) {
		throw new Error("Facebook is not configured");
	}
	return facebook;
}

describe("GitHub", () => {
	it("sends the person to GitHub with PKCE, state, the email scope and no sign-up", () => {
		const { client } = clientWith({ github: GITHUB }, []);
		const url = new URL(client.authorizationUrl("GITHUB", { ...AUTHORIZATION, loginHint: "ada" }));
		expect(`${url.origin}${url.pathname}`).toBe("https://github.com/login/oauth/authorize");
		expect(Object.fromEntries(url.searchParams)).toEqual({
			client_id: "gh-client",
			redirect_uri: EXCHANGE.redirectUri,
			scope: "read:user user:email",
			state: "state-1",
			code_challenge: "challenge-1",
			code_challenge_method: "S256",
			login: "ada",
			allow_signup: "false",
		});
		expect(client.provider("GITHUB").returnsByFormPost).toBe(false);
	});

	it("exchanges the code, then reads the user and their primary verified email", async () => {
		const { client, requests } = clientWith({ github: GITHUB }, [
			jsonAnswer(TOKEN),
			jsonAnswer(USER),
			jsonAnswer([
				{ email: "old@example.com", primary: false, verified: true, visibility: null },
				{ email: "ada@example.com", primary: true, verified: true, visibility: "private" },
			]),
		]);
		await expect(client.profile("GITHUB", EXCHANGE)).resolves.toEqual({
			provider: "GITHUB",
			subject: "42",
			email: "ada@example.com",
			emailVerified: true,
			name: "Ada Lovelace",
			pictureUrl: "https://avatars/42",
		});
		const [token, user, emails] = requests;
		expect(token).toMatchObject({ method: "POST", url: GITHUB_TOKEN_URL, headers: { accept: "application/json" } });
		expect(Object.fromEntries(new URLSearchParams(token?.body ?? ""))).toEqual({
			client_id: "gh-client",
			client_secret: "gh-secret",
			code: "code-1",
			redirect_uri: EXCHANGE.redirectUri,
			code_verifier: "verifier-1",
		});
		expect(user).toMatchObject({
			url: `${GITHUB_API_BASE_URL}/user`,
			headers: { authorization: "Bearer gho_1", accept: "application/vnd.github+json", "x-github-api-version": GITHUB_API_VERSION, "user-agent": "kit-social-sign-in" },
		});
		expect(emails?.url).toBe(`${GITHUB_API_BASE_URL}/user/emails`);
	});

	it("falls back to the login for the name and reports no email when none is primary", async () => {
		const { client } = clientWith({ github: { ...GITHUB, userAgent: "acme" } }, [
			jsonAnswer(TOKEN),
			jsonAnswer({ id: 7, login: "bob", name: null }),
			jsonAnswer([{ email: "bob@example.com", primary: false, verified: true }]),
		]);
		await expect(client.profile("GITHUB", EXCHANGE)).resolves.toEqual({ provider: "GITHUB", subject: "7", email: null, emailVerified: false, name: "bob", pictureUrl: null });
	});

	it("reports an unverified primary email as unverified", async () => {
		const { client } = clientWith({ github: GITHUB }, [jsonAnswer(TOKEN), jsonAnswer(USER), jsonAnswer([{ email: "ada@example.com", primary: true, verified: false }])]);
		await expect(client.profile("GITHUB", EXCHANGE)).resolves.toMatchObject({ email: "ada@example.com", emailVerified: false });
	});

	it("reads GitHub's HTTP 200 error answer, and a 4xx, as a refused code", async () => {
		const described = clientWith({ github: GITHUB }, [jsonAnswer({ error: "bad_verification_code", error_description: "The code passed is incorrect or expired." })]);
		await expectRefusal(described.client.profile("GITHUB", EXCHANGE), "CODE_REJECTED", "incorrect or expired");
		const bare = clientWith({ github: GITHUB }, [jsonAnswer({ error: "incorrect_client_credentials" })]);
		await expectRefusal(bare.client.profile("GITHUB", EXCHANGE), "CODE_REJECTED", "incorrect_client_credentials");
		const status = clientWith({ github: GITHUB }, [jsonAnswer({ message: "Not Found" }, 404)]);
		await expect(status.client.profile("GITHUB", EXCHANGE)).rejects.toMatchObject({ rejection: "CODE_REJECTED" });
	});

	it("checks, deletes a token and deletes the whole grant with the app's Basic auth", async () => {
		const { client, requests } = clientWith({ github: GITHUB }, [jsonAnswer({ id: 1, scopes: ["read:user"], user: USER }), EMPTY, EMPTY]);
		const github = githubOf(client);
		await expect(client.run(github.checkToken("gho_1"))).resolves.toEqual({ id: 1, scopes: ["read:user"], user: USER });
		await expect(client.run(github.deleteToken("gho_1"))).resolves.toBeUndefined();
		await expect(client.run(github.deleteGrant("gho_1"))).resolves.toBeUndefined();
		const basic = `Basic ${Buffer.from("gh-client:gh-secret").toString("base64")}`;
		expect(requests.map((request: RecordedRequest) => [request.method, request.url, request.headers.authorization, request.body])).toEqual([
			["POST", `${GITHUB_API_BASE_URL}/applications/gh-client/token`, basic, '{"access_token":"gho_1"}'],
			["DELETE", `${GITHUB_API_BASE_URL}/applications/gh-client/token`, basic, '{"access_token":"gho_1"}'],
			["DELETE", `${GITHUB_API_BASE_URL}/applications/gh-client/grant`, basic, '{"access_token":"gho_1"}'],
		]);
	});
});

describe("Facebook", () => {
	const GRAPH = `${FACEBOOK_GRAPH_BASE_URL}/v23.0`;
	const proofOf = (token: string): string => createHmac("sha256", "fb-secret").update(token).digest("hex");

	it("sends the person to the pinned dialog version with PKCE and the email permission", () => {
		const { client } = clientWith({ facebook: { ...FACEBOOK, graphVersion: "v24.0" } }, []);
		const url = new URL(client.authorizationUrl("FACEBOOK", AUTHORIZATION));
		expect(`${url.origin}${url.pathname}`).toBe("https://www.facebook.com/v24.0/dialog/oauth");
		expect(Object.fromEntries(url.searchParams)).toEqual({
			client_id: "fb-app",
			redirect_uri: EXCHANGE.redirectUri,
			response_type: "code",
			scope: "email,public_profile",
			state: "state-1",
			code_challenge: "challenge-1",
			code_challenge_method: "S256",
		});
		expect(client.provider("FACEBOOK").returnsByFormPost).toBe(false);
	});

	it("exchanges the code and reads /me with an appsecret_proof; the email is never treated as verified", async () => {
		const { client, requests } = clientWith({ facebook: FACEBOOK }, [
			jsonAnswer({ access_token: "EAA1", token_type: "bearer", expires_in: 5_183_944 }),
			jsonAnswer({ id: "fb-9", name: "Ada", email: "ada@example.com", picture: { data: { url: "https://fb/pic" } } }),
		]);
		await expect(client.profile("FACEBOOK", EXCHANGE)).resolves.toEqual({
			provider: "FACEBOOK",
			subject: "fb-9",
			email: "ada@example.com",
			emailVerified: false,
			name: "Ada",
			pictureUrl: "https://fb/pic",
		});
		const [token, me] = requests;
		const tokenUrl = new URL(token?.url ?? "");
		expect(`${tokenUrl.origin}${tokenUrl.pathname}`).toBe(`${GRAPH}/oauth/access_token`);
		expect(Object.fromEntries(tokenUrl.searchParams)).toEqual({
			client_id: "fb-app",
			client_secret: "fb-secret",
			redirect_uri: EXCHANGE.redirectUri,
			code: "code-1",
			code_verifier: "verifier-1",
		});
		const meUrl = new URL(me?.url ?? "");
		expect(Object.fromEntries(meUrl.searchParams)).toEqual({ fields: "id,name,email,picture.type(large)", access_token: "EAA1", appsecret_proof: proofOf("EAA1") });
	});

	it("reads a bare profile and treats a refused code as a refusal", async () => {
		const bare = clientWith({ facebook: FACEBOOK }, [jsonAnswer({ access_token: "EAA1", token_type: "bearer" }), jsonAnswer({ id: "fb-9" })]);
		await expect(bare.client.profile("FACEBOOK", EXCHANGE)).resolves.toEqual({
			provider: "FACEBOOK",
			subject: "fb-9",
			email: null,
			emailVerified: false,
			name: null,
			pictureUrl: null,
		});
		const refused = clientWith({ facebook: FACEBOOK }, [jsonAnswer({ error: { message: "Invalid verification code format.", type: "OAuthException", code: 100 } }, 400)]);
		await expect(refused.client.profile("FACEBOOK", EXCHANGE)).rejects.toMatchObject({ rejection: "CODE_REJECTED" });
	});

	it("inspects a token with the app token and removes the person's grant", async () => {
		const debug = { data: { app_id: "fb-app", is_valid: true, user_id: "fb-9", expires_at: 1_900_000_000, scopes: ["email"] } };
		const { client, requests } = clientWith({ facebook: FACEBOOK }, [jsonAnswer(debug), jsonAnswer({ success: true })]);
		const facebook = facebookOf(client);
		await expect(client.run(facebook.debugToken("EAA1"))).resolves.toEqual(debug);
		await expect(client.run(facebook.revokePermissions("EAA1"))).resolves.toBe(true);
		const [inspect, revoke] = requests;
		expect(Object.fromEntries(new URL(inspect?.url ?? "").searchParams)).toEqual({ input_token: "EAA1", access_token: "fb-app|fb-secret" });
		expect(revoke?.method).toBe("DELETE");
		expect(Object.fromEntries(new URL(revoke?.url ?? "").searchParams)).toEqual({ access_token: "EAA1", appsecret_proof: proofOf("EAA1") });
	});
});
