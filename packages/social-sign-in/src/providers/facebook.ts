import { createHmac } from "node:crypto";

import { VendorApi, VendorCallOptionsSchema, withQuery } from "@kit/effect";
import { Effect } from "effect";
import { HttpClientRequest } from "effect/http";
import { z } from "zod";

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

// Facebook Login, manual flow (https://developers.facebook.com/docs/facebook-login/guides/advanced/manual-flow, read
// 2026-12-04): OAuth 2.0 with PKCE, the profile from the Graph API's `/me`. Every Graph call made with a user token
// carries `appsecret_proof` (HMAC-SHA256 of the token under the app secret). Facebook does not say whether the email
// it returns was verified, so the profile reports `emailVerified: false` (no automatic linking by email, decision A2).

export const FACEBOOK_DIALOG_BASE_URL = "https://www.facebook.com";
export const FACEBOOK_GRAPH_BASE_URL = "https://graph.facebook.com";

/** The app's id and secret, and the Graph API version every call pins. */
export const FacebookSignInOptionsSchema = VendorCallOptionsSchema.extend({
	appId: z.string().min(1),
	appSecret: z.string().min(1),
	graphVersion: z
		.string()
		.regex(/^v\d+\.\d+$/u)
		.default("v23.0"),
});
export type FacebookSignInOptionsInput = z.input<typeof FacebookSignInOptionsSchema>;

/** `GET /me?fields=id,name,email,picture`: the fields the kit reads. */
export const FacebookUserSchema = z.object({
	id: z.string().min(1),
	name: z.string().optional(),
	email: z.string().optional(),
	picture: z.object({ data: z.object({ url: z.string() }) }).optional(),
});
export type FacebookUser = z.infer<typeof FacebookUserSchema>;

/** `GET /debug_token`: what Facebook says about a user token. */
export const FacebookTokenDebugSchema = z.object({
	data: z.object({
		app_id: z.string(),
		is_valid: z.boolean(),
		user_id: z.string().optional(),
		expires_at: z.number().optional(),
		scopes: z.array(z.string()).optional(),
	}),
});
export type FacebookTokenDebug = z.infer<typeof FacebookTokenDebugSchema>;

/** `DELETE /me/permissions`: whether the grant was removed. */
export const FacebookSuccessSchema = z.object({ success: z.boolean() });

/**
 * Sign in with Facebook, plus the Graph calls around it: the user, inspecting a token, and removing the person's
 * grant.
 *
 * **How to use:** `new SocialSignInClient({ facebook: { appId, appSecret } })`; `yield* facebook.debugToken(token)`.
 * **Where to use:** the product's social sign-in.
 * **Design:** Inheritance — the call policy from `VendorApi` (DRY); Strategy — implements
 * {@link SocialSignInProvider}; Encapsulation — the app secret only signs proofs and the app token.
 */
export class FacebookSignIn extends VendorApi implements SocialSignInProvider {
	public readonly provider = "FACEBOOK";
	public readonly returnsByFormPost: boolean = false;
	private readonly _appId: string;
	private readonly _appSecret: string;
	private readonly _graph: string;
	private readonly _dialog: string;

	/**
	 * Validates the options and pins the Graph version.
	 *
	 * **How to use:** `new FacebookSignIn({ appId, appSecret })`.
	 * **Where to use:** {@link SocialSignInClient} builds it.
	 * **Design:** SRP — configuration only.
	 */
	public constructor(input: FacebookSignInOptionsInput) {
		const options = FacebookSignInOptionsSchema.parse(input);
		super("facebook", options);
		this._appId = options.appId;
		this._appSecret = options.appSecret;
		this._graph = `${FACEBOOK_GRAPH_BASE_URL}/${options.graphVersion}`;
		this._dialog = `${FACEBOOK_DIALOG_BASE_URL}/${options.graphVersion}/dialog/oauth`;
	}

	/**
	 * The URL that sends the person to Facebook: PKCE S256, `state`, the email and public profile permissions.
	 *
	 * **How to use:** `facebook.authorizationUrl({ redirectUri, state, codeChallenge, nonce })`.
	 * **Where to use:** starting a sign-in.
	 * **Design:** SRP — one URL.
	 */
	public authorizationUrl(request: SocialAuthorizationRequest): string {
		return authorizationUrlOf(this._dialog, {
			client_id: this._appId,
			redirect_uri: request.redirectUri,
			response_type: "code",
			scope: "email,public_profile",
			state: request.state,
			code_challenge: request.codeChallenge,
			code_challenge_method: "S256",
		});
	}

	/**
	 * Exchanges the code for a user token. `GET /oauth/access_token`; a refused code is `CODE_REJECTED`.
	 *
	 * **How to use:** `yield* facebook.exchangeCode(exchange)`.
	 * **Where to use:** inside {@link FacebookSignIn.profileFor}.
	 * **Design:** SRP — shapes one request.
	 */
	public exchangeCode(exchange: SocialCodeExchange): SocialProgram<OAuthTokenResponse> {
		const request = withQuery(HttpClientRequest.get(`${this._graph}/oauth/access_token`), {
			client_id: this._appId,
			client_secret: this._appSecret,
			redirect_uri: exchange.redirectUri,
			code: exchange.code,
			code_verifier: exchange.codeVerifier,
		});
		return codeRejectionOf("facebook", this.json("exchangeCode", request, OAuthTokenResponseSchema));
	}

	/**
	 * The signed-in user's id, name, email and picture. `GET /me`.
	 *
	 * **How to use:** `yield* facebook.me(accessToken)`.
	 * **Where to use:** building the profile.
	 * **Design:** SRP — shapes one request with its proof.
	 */
	public me(accessToken: string): SocialProgram<FacebookUser> {
		return this.json("me", this.userRequest(HttpClientRequest.get(`${this._graph}/me`), accessToken, { fields: "id,name,email,picture.type(large)" }), FacebookUserSchema);
	}

	/**
	 * What Facebook says about a user token (its app, validity, user and scopes), asked with the app token.
	 * `GET /debug_token`.
	 *
	 * **How to use:** `yield* facebook.debugToken(userToken)`.
	 * **Where to use:** support tooling; checking a token handed over by a native app.
	 * **Design:** SRP — shapes one request.
	 */
	public debugToken(inputToken: string): SocialProgram<FacebookTokenDebug> {
		const request = withQuery(HttpClientRequest.get(`${this._graph}/debug_token`), { input_token: inputToken, access_token: `${this._appId}|${this._appSecret}` });
		return this.json("debugToken", request, FacebookTokenDebugSchema);
	}

	/**
	 * Removes every permission the person granted this app (the app disappears from their settings).
	 * `DELETE /me/permissions`.
	 *
	 * **How to use:** `yield* facebook.revokePermissions(accessToken)`.
	 * **Where to use:** unlinking, when the product kept a token.
	 * **Design:** SRP — shapes one request.
	 */
	public revokePermissions(accessToken: string): SocialProgram<boolean> {
		return Effect.map(
			this.json("revokePermissions", this.userRequest(HttpClientRequest.delete(`${this._graph}/me/permissions`), accessToken, {}), FacebookSuccessSchema),
			(answer: z.infer<typeof FacebookSuccessSchema>): boolean => answer.success,
		);
	}

	/**
	 * The person behind a code: the token, then `/me`.
	 *
	 * **How to use:** `client.profile("FACEBOOK", exchange)`.
	 * **Where to use:** completing a sign-in.
	 * **Design:** SRP — composes the two calls; the email is reported unverified (Facebook does not say).
	 */
	public profileFor(exchange: SocialCodeExchange): SocialProgram<SocialProfile> {
		return Effect.flatMap(this.exchangeCode(exchange), (tokens: OAuthTokenResponse) =>
			Effect.map(this.me(tokens.access_token), (user: FacebookUser): SocialProfile => ({
				provider: "FACEBOOK",
				subject: user.id,
				email: user.email ?? null,
				emailVerified: false,
				name: user.name ?? null,
				pictureUrl: user.picture?.data.url ?? null,
			})),
		);
	}

	/**
	 * A Graph call as the user: their token and its `appsecret_proof` in the query.
	 *
	 * **Design:** SRP — the proof every user call carries (DRY).
	 */
	private userRequest(request: HttpClientRequest.HttpClientRequest, accessToken: string, query: Readonly<Record<string, string>>): HttpClientRequest.HttpClientRequest {
		const proof = createHmac("sha256", this._appSecret).update(accessToken).digest("hex");
		return withQuery(request, { ...query, access_token: accessToken, appsecret_proof: proof });
	}
}
