import { VendorApi, VendorCallOptionsSchema, withJsonBody } from "@kit/effect";
import { Effect } from "effect";
import { HttpClientRequest } from "effect/http";
import { z } from "zod";

import { SocialTokenRejectedError } from "../social-sign-in-errors";
import type { SocialProfile } from "../social-profile";
import { codeRejectionOf } from "./provider-programs";
import {
	authorizationUrlOf,
	OAuthTokenResponseSchema,
	type OAuthTokenResponse,
	type SocialAuthorizationRequest,
	type SocialCodeExchange,
	type SocialProgram,
	type SocialSignInProvider,
} from "./social-sign-in-provider";

// GitHub OAuth apps (https://docs.github.com/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps, read
// 2026-12-04): plain OAuth 2.0 with PKCE (S256), no ID token, so the profile comes from the REST API. The token
// endpoint answers a refused code with HTTP 200 and an `error` field. The account's email comes from
// `GET /user/emails`, which says which address is primary and whether GitHub verified it.

export const GITHUB_AUTHORIZATION_URL = "https://github.com/login/oauth/authorize";
export const GITHUB_TOKEN_URL = "https://github.com/login/oauth/access_token";
export const GITHUB_API_BASE_URL = "https://api.github.com";
/** The REST API version every call pins. */
export const GITHUB_API_VERSION = "2022-11-28";

/** The OAuth app's credentials and the `User-Agent` GitHub requires on every API call. */
export const GitHubSignInOptionsSchema = VendorCallOptionsSchema.extend({
	clientId: z.string().min(1),
	clientSecret: z.string().min(1),
	userAgent: z.string().min(1).default("kit-social-sign-in"),
});
export type GitHubSignInOptionsInput = z.input<typeof GitHubSignInOptionsSchema>;

/** The token endpoint's answer: a token, or (with HTTP 200) an error such as `bad_verification_code`. */
export const GitHubTokenAnswerSchema = z.union([OAuthTokenResponseSchema, z.object({ error: z.string().min(1), error_description: z.string().optional() })]);

/** `GET /user`: the fields the kit reads. */
export const GitHubUserSchema = z.object({
	id: z.number().int(),
	login: z.string().min(1),
	name: z.string().nullable().optional(),
	avatar_url: z.string().optional(),
});
export type GitHubUser = z.infer<typeof GitHubUserSchema>;

/** One entry of `GET /user/emails`. */
export const GitHubEmailSchema = z.object({
	email: z.string().min(1),
	primary: z.boolean(),
	verified: z.boolean(),
	visibility: z.string().nullable().optional(),
});
export type GitHubEmail = z.infer<typeof GitHubEmailSchema>;

/** An app token's authorization (`POST /applications/{client_id}/token`): the fields the kit reads. */
export const GitHubAuthorizationSchema = z.object({
	id: z.number().int(),
	scopes: z.array(z.string()).nullable().optional(),
	user: GitHubUserSchema.nullable().optional(),
});
export type GitHubAuthorization = z.infer<typeof GitHubAuthorizationSchema>;

/**
 * Sign in with GitHub, plus the OAuth app API around it: the user and their emails, checking a token, deleting a token
 * or the whole grant.
 *
 * **How to use:** `new SocialSignInClient({ github: { clientId, clientSecret } })`; `yield* github.deleteGrant(token)`.
 * **Where to use:** the product's social sign-in.
 * **Design:** Inheritance — the call policy from `VendorApi` (DRY); Strategy — implements
 * {@link SocialSignInProvider}; SRP — GitHub's endpoints and answers only.
 */
export class GitHubSignIn extends VendorApi implements SocialSignInProvider {
	public readonly provider = "GITHUB";
	public readonly returnsByFormPost: boolean = false;
	private readonly _clientId: string;
	private readonly _clientSecret: string;
	private readonly _userAgent: string;

	/**
	 * Validates the options.
	 *
	 * **How to use:** `new GitHubSignIn({ clientId, clientSecret })`.
	 * **Where to use:** {@link SocialSignInClient} builds it.
	 * **Design:** SRP — configuration only.
	 */
	public constructor(input: GitHubSignInOptionsInput) {
		const options = GitHubSignInOptionsSchema.parse(input);
		super("github", options);
		this._clientId = options.clientId;
		this._clientSecret = options.clientSecret;
		this._userAgent = options.userAgent;
	}

	/**
	 * The URL that sends the person to GitHub: PKCE S256, `state`, the profile and email scopes.
	 *
	 * **How to use:** `github.authorizationUrl({ redirectUri, state, codeChallenge, nonce })`.
	 * **Where to use:** starting a sign-in.
	 * **Design:** SRP — one URL.
	 */
	public authorizationUrl(request: SocialAuthorizationRequest): string {
		return authorizationUrlOf(GITHUB_AUTHORIZATION_URL, {
			client_id: this._clientId,
			redirect_uri: request.redirectUri,
			scope: "read:user user:email",
			state: request.state,
			code_challenge: request.codeChallenge,
			code_challenge_method: "S256",
			login: request.loginHint,
			allow_signup: "false",
		});
	}

	/**
	 * Exchanges the code for an access token; a refused code (HTTP 200 with `error`, or a 4xx) is `CODE_REJECTED`.
	 *
	 * **How to use:** `yield* github.exchangeCode(exchange)`.
	 * **Where to use:** inside {@link GitHubSignIn.profileFor}.
	 * **Design:** SRP — shapes one request and reads GitHub's two answer forms.
	 */
	public exchangeCode(exchange: SocialCodeExchange): SocialProgram<OAuthTokenResponse> {
		const request = HttpClientRequest.bodyUrlParams(HttpClientRequest.setHeader(HttpClientRequest.post(GITHUB_TOKEN_URL), "accept", "application/json"), {
			client_id: this._clientId,
			client_secret: this._clientSecret,
			code: exchange.code,
			redirect_uri: exchange.redirectUri,
			code_verifier: exchange.codeVerifier,
		});
		return Effect.flatMap(codeRejectionOf("github", this.json("exchangeCode", request, GitHubTokenAnswerSchema)), (answer: z.infer<typeof GitHubTokenAnswerSchema>) =>
			"error" in answer
				? Effect.fail(new SocialTokenRejectedError({ provider: "github", rejection: "CODE_REJECTED", reason: answer.error_description ?? answer.error }))
				: Effect.succeed(answer),
		);
	}

	/**
	 * The signed-in user. `GET /user`.
	 *
	 * **How to use:** `yield* github.user(accessToken)`.
	 * **Where to use:** building the profile.
	 * **Design:** SRP — shapes one request.
	 */
	public user(accessToken: string): SocialProgram<GitHubUser> {
		return this.json("user", this.apiRequest(HttpClientRequest.get(`${GITHUB_API_BASE_URL}/user`), accessToken), GitHubUserSchema);
	}

	/**
	 * The user's email addresses, with which is primary and verified. `GET /user/emails` (scope `user:email`).
	 *
	 * **How to use:** `yield* github.emails(accessToken)`.
	 * **Where to use:** building the profile.
	 * **Design:** SRP — shapes one request.
	 */
	public emails(accessToken: string): SocialProgram<readonly GitHubEmail[]> {
		return this.json("emails", this.apiRequest(HttpClientRequest.get(`${GITHUB_API_BASE_URL}/user/emails`), accessToken), z.array(GitHubEmailSchema));
	}

	/**
	 * Checks an app token is still valid (its authorization, or a refusal). `POST /applications/{client_id}/token`.
	 *
	 * **How to use:** `yield* github.checkToken(accessToken)`.
	 * **Where to use:** support tooling.
	 * **Design:** SRP — shapes one request (app credentials as Basic auth).
	 */
	public checkToken(accessToken: string): SocialProgram<GitHubAuthorization> {
		return this.json("checkToken", this.appRequest(HttpClientRequest.post(this.applicationUrl("token")), accessToken), GitHubAuthorizationSchema);
	}

	/**
	 * Deletes one app token. `DELETE /applications/{client_id}/token`.
	 *
	 * **How to use:** `yield* github.deleteToken(accessToken)`.
	 * **Where to use:** signing out of GitHub on the product's side.
	 * **Design:** SRP — shapes one request; nothing to read back.
	 */
	public deleteToken(accessToken: string): SocialProgram<void> {
		return this.acknowledged("deleteToken", this.appRequest(HttpClientRequest.delete(this.applicationUrl("token")), accessToken));
	}

	/**
	 * Deletes the user's whole grant to this app (every token). `DELETE /applications/{client_id}/grant`.
	 *
	 * **How to use:** `yield* github.deleteGrant(accessToken)`.
	 * **Where to use:** unlinking, when the product kept a token.
	 * **Design:** SRP — shapes one request; nothing to read back.
	 */
	public deleteGrant(accessToken: string): SocialProgram<void> {
		return this.acknowledged("deleteGrant", this.appRequest(HttpClientRequest.delete(this.applicationUrl("grant")), accessToken));
	}

	/**
	 * The person behind a code: the token, then the user and their emails; the primary email is the profile's.
	 *
	 * **How to use:** `client.profile("GITHUB", exchange)`.
	 * **Where to use:** completing a sign-in.
	 * **Design:** SRP — composes the three calls.
	 */
	public profileFor(exchange: SocialCodeExchange): SocialProgram<SocialProfile> {
		return Effect.flatMap(this.exchangeCode(exchange), (tokens: OAuthTokenResponse) =>
			Effect.map(
				Effect.all([this.user(tokens.access_token), this.emails(tokens.access_token)]),
				([user, emails]: readonly [GitHubUser, readonly GitHubEmail[]]): SocialProfile => {
					const primary = emails.find((email: GitHubEmail): boolean => email.primary);
					return {
						provider: "GITHUB",
						subject: String(user.id),
						email: primary?.email ?? null,
						emailVerified: primary?.verified ?? false,
						name: user.name ?? user.login,
						pictureUrl: user.avatar_url ?? null,
					};
				},
			),
		);
	}

	/**
	 * A REST call as the user: their token, the pinned API version, GitHub's media type and our `User-Agent`.
	 *
	 * **Design:** SRP — the headers every user call carries (DRY).
	 */
	private apiRequest(request: HttpClientRequest.HttpClientRequest, accessToken: string): HttpClientRequest.HttpClientRequest {
		return HttpClientRequest.setHeaders(HttpClientRequest.bearerToken(request, accessToken), this.apiHeaders());
	}

	/**
	 * An OAuth-app call: the app's id and secret as Basic auth, the user's token in the JSON body.
	 *
	 * **Design:** SRP — the app calls' shape (DRY).
	 */
	private appRequest(request: HttpClientRequest.HttpClientRequest, accessToken: string): HttpClientRequest.HttpClientRequest {
		return withJsonBody(HttpClientRequest.setHeaders(HttpClientRequest.basicAuth(request, this._clientId, this._clientSecret), this.apiHeaders()), {
			access_token: accessToken,
		});
	}

	/**
	 * The headers GitHub's REST API asks for.
	 *
	 * **Design:** SRP — one place for the version pin.
	 */
	private apiHeaders(): Readonly<Record<string, string>> {
		return { accept: "application/vnd.github+json", "x-github-api-version": GITHUB_API_VERSION, "user-agent": this._userAgent };
	}

	/**
	 * `/applications/{client_id}/{path}`.
	 *
	 * **Design:** SRP — the encoded app path.
	 */
	private applicationUrl(path: string): string {
		return `${GITHUB_API_BASE_URL}/applications/${encodeURIComponent(this._clientId)}/${path}`;
	}
}
