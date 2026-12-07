import { VendorCallOptionsSchema } from "@kit/effect";
import { Effect } from "effect";
import type { Signature } from "effect/crypto";
import { HttpClientRequest } from "effect/http";
import { z } from "zod";

import { SocialTokenRejectedError, type SocialSignInError } from "../social-sign-in-errors";
import type { SocialProfile } from "../social-profile";
import type { IdTokenClaims } from "./id-token-verifier";
import { OidcSignInApi } from "./oidc-sign-in-api";
import { parsedAs } from "./provider-programs";
import type { SocialProgram } from "./social-sign-in-provider";

// Google Identity (https://developers.google.com/identity/openid-connect/openid-connect, read 2026-12-04): OpenID
// Connect with PKCE; ID tokens are RS256, issued by `https://accounts.google.com` (older ones say `accounts.google.com`).

export const GOOGLE_AUTHORIZATION_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";
export const GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";
export const GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke";
export const GOOGLE_ISSUERS: readonly string[] = ["https://accounts.google.com", "accounts.google.com"];

/** The client registered in Google Cloud, and optionally the Workspace domain every account must belong to. */
export const GoogleSignInOptionsSchema = VendorCallOptionsSchema.extend({
	clientId: z.string().min(1),
	clientSecret: z.string().min(1),
	/** A Google Workspace domain: accounts outside it are refused (checked on the token's `hd`, not only the URL hint). */
	hostedDomain: z.string().min(1).optional(),
});
export type GoogleSignInOptionsInput = z.input<typeof GoogleSignInOptionsSchema>;

/** The ID token claims Google documents (the ones the kit reads). */
export const GoogleIdTokenClaimsSchema = z.object({
	sub: z.string().min(1),
	email: z.string().optional(),
	email_verified: z.boolean().optional(),
	name: z.string().optional(),
	picture: z.string().optional(),
	hd: z.string().optional(),
});

/** Google's UserInfo answer (the same fields as the ID token). */
export const GoogleUserInfoSchema = GoogleIdTokenClaimsSchema;
export type GoogleUserInfo = z.infer<typeof GoogleUserInfoSchema>;

/**
 * Sign in with Google: OpenID Connect with PKCE, plus the rest of Google's sign-in API (UserInfo, refresh, revoke).
 * With `hostedDomain`, only that Workspace's accounts get in.
 *
 * **How to use:** `new SocialSignInClient({ google: { clientId, clientSecret } })`, or `new GoogleSignIn(options)` in
 * Effect code; `yield* google.revokeToken(token)`.
 * **Where to use:** the product's social sign-in.
 * **Design:** Inheritance — the flow comes from {@link OidcSignInApi} (Template Method); SRP — Google's endpoints,
 * credentials and claims only.
 */
export class GoogleSignIn extends OidcSignInApi {
	public readonly provider = "GOOGLE";
	private readonly _clientSecret: string;
	private readonly _hostedDomain: string | undefined;

	/**
	 * Validates the options and names Google's endpoints.
	 *
	 * **How to use:** `new GoogleSignIn({ clientId, clientSecret })`.
	 * **Where to use:** {@link SocialSignInClient} builds it.
	 * **Design:** SRP — configuration only.
	 */
	public constructor(input: GoogleSignInOptionsInput) {
		const options = GoogleSignInOptionsSchema.parse(input);
		super("google", options, options.clientId, {
			authorizationUrl: GOOGLE_AUTHORIZATION_URL,
			tokenUrl: GOOGLE_TOKEN_URL,
			jwksUrl: GOOGLE_JWKS_URL,
			issuer: GOOGLE_ISSUERS,
			algorithms: ["RS256"],
			scope: "openid email profile",
		});
		this._clientSecret = options.clientSecret;
		this._hostedDomain = options.hostedDomain;
	}

	/**
	 * The person's profile from Google's UserInfo endpoint.
	 *
	 * **How to use:** `yield* google.userInfo(accessToken)`.
	 * **Where to use:** refreshing a profile later with a stored access token.
	 * **Design:** SRP — shapes one request.
	 */
	public userInfo(accessToken: string): SocialProgram<GoogleUserInfo> {
		return this.json("userInfo", HttpClientRequest.bearerToken(HttpClientRequest.get(GOOGLE_USERINFO_URL), accessToken), GoogleUserInfoSchema);
	}

	/**
	 * Revokes an access or refresh token (and with it the person's grant to this client).
	 *
	 * **How to use:** `yield* google.revokeToken(token)`.
	 * **Where to use:** unlinking, when the product kept a token.
	 * **Design:** SRP — shapes one request; nothing to read back.
	 */
	public revokeToken(token: string): SocialProgram<void> {
		return this.acknowledged("revokeToken", HttpClientRequest.bodyUrlParams(HttpClientRequest.post(GOOGLE_REVOKE_URL), { token }));
	}

	/**
	 * Account chooser every time (a shared computer must not sign the last person in silently), and the domain hint.
	 *
	 * **How to use:** called by {@link OidcSignInApi.authorizationUrl}; never directly.
	 * **Where to use:** building Google's authorization URL.
	 * **Design:** Template Method hook.
	 */
	protected override extraAuthorizationParameters(): Readonly<Record<string, string | undefined>> {
		return { prompt: "select_account", hd: this._hostedDomain };
	}

	/**
	 * The client secret, sent in the form body.
	 *
	 * **How to use:** called by the inherited token requests; never directly.
	 * **Where to use:** the code exchange and the refresh.
	 * **Design:** Template Method hook.
	 */
	protected clientCredentials(): Effect.Effect<Readonly<Record<string, string>>, SocialSignInError, Signature.Signature> {
		return Effect.succeed({ client_id: this.clientId, client_secret: this._clientSecret });
	}

	/**
	 * Google's claims as a profile; an account outside `hostedDomain` is refused.
	 *
	 * **How to use:** called by {@link OidcSignInApi.profileFor}; never directly.
	 * **Where to use:** after the ID token is verified.
	 * **Design:** Template Method hook.
	 */
	protected profileOf(claims: IdTokenClaims): Effect.Effect<SocialProfile, SocialTokenRejectedError> {
		const hostedDomain = this._hostedDomain;
		return Effect.flatMap(parsedAs("google", GoogleIdTokenClaimsSchema, claims, "CLAIMS_INVALID"), (google: z.infer<typeof GoogleIdTokenClaimsSchema>) => {
			if (hostedDomain !== undefined && google.hd !== hostedDomain) {
				return Effect.fail(
					new SocialTokenRejectedError({ provider: "google", rejection: "HOSTED_DOMAIN_MISMATCH", reason: `the account is not in the ${hostedDomain} Workspace` }),
				);
			}
			const profile: SocialProfile = {
				provider: "GOOGLE",
				subject: google.sub,
				email: google.email ?? null,
				emailVerified: google.email !== undefined && google.email_verified === true,
				name: google.name ?? null,
				pictureUrl: google.picture ?? null,
			};
			return Effect.succeed(profile);
		});
	}
}
