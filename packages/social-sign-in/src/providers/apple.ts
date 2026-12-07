import { VendorCallOptionsSchema } from "@kit/effect";
import { Clock, Effect, Redacted, Schema } from "effect";
import type { Signature } from "effect/crypto";
import { HttpClientRequest } from "effect/http";
import { Jwk, Jwt, type JoseError } from "effect/jose";
import { z } from "zod";

import { SocialTokenRejectedError, type SocialSignInError } from "../social-sign-in-errors";
import type { SocialProfile } from "../social-profile";
import type { IdTokenClaims } from "./id-token-verifier";
import { OidcSignInApi } from "./oidc-sign-in-api";
import { parsedAs } from "./provider-programs";
import type { SocialProgram } from "./social-sign-in-provider";

// Sign in with Apple (https://developer.apple.com/documentation/signinwithapplerestapi, read 2026-12-04): OpenID
// Connect with PKCE. The client secret is not a string but an ES256 JWT the product signs with its team's private key
// (made here per request, five minutes long). Asking for `name email` obliges `response_mode=form_post`: Apple POSTs
// the code to the redirect URI. `email_verified` and `is_private_email` arrive as booleans or as "true"/"false".

export const APPLE_BASE_URL = "https://appleid.apple.com";
export const APPLE_AUTHORIZATION_URL = `${APPLE_BASE_URL}/auth/authorize`;
export const APPLE_TOKEN_URL = `${APPLE_BASE_URL}/auth/token`;
export const APPLE_JWKS_URL = `${APPLE_BASE_URL}/auth/keys`;
export const APPLE_REVOKE_URL = `${APPLE_BASE_URL}/auth/revoke`;

/** Seconds a generated client secret is valid (Apple allows up to six months; one request needs a few seconds). */
const APPLE_CLIENT_SECRET_LIFETIME_SECONDS = 300;

/** Milliseconds in a second. */
const MS_PER_SECOND = 1000;

/** The Services ID, the team, and the Sign in with Apple key (its id and its PKCS#8 PEM). */
export const AppleSignInOptionsSchema = VendorCallOptionsSchema.extend({
	/** The Services ID (web) or bundle id (native) the tokens are issued to. */
	clientId: z.string().min(1),
	teamId: z.string().min(1),
	keyId: z.string().min(1),
	/** The `.p8` key's PEM ("-----BEGIN PRIVATE KEY-----…"). */
	privateKey: z.string().min(1),
});
export type AppleSignInOptionsInput = z.input<typeof AppleSignInOptionsSchema>;

/** Apple's boolean claims: sometimes JSON booleans, sometimes the strings "true" and "false". */
const AppleBooleanSchema = z.union([z.boolean(), z.enum(["true", "false"])]).transform((value: boolean | "true" | "false"): boolean => value === true || value === "true");

/** The ID token claims the kit reads. */
export const AppleIdTokenClaimsSchema = z.object({
	sub: z.string().min(1),
	email: z.string().optional(),
	email_verified: AppleBooleanSchema.optional(),
	/** A relay address (`…@privaterelay.appleid.com`): still a verified, deliverable email. */
	is_private_email: AppleBooleanSchema.optional(),
});

/** The claims of the client secret Apple asks for. */
const AppleClientSecretClaims = Schema.Struct({ iss: Schema.String, sub: Schema.String, aud: Schema.String, iat: Schema.Number, exp: Schema.Number });

/** What may be revoked. */
export type AppleTokenKind = "access_token" | "refresh_token";

/**
 * Sign in with Apple: OpenID Connect with PKCE and a signed client secret, plus refresh and revoke (App Store rules
 * require revoking when a person deletes their account).
 *
 * **How to use:** `new SocialSignInClient({ apple: { clientId, teamId, keyId, privateKey } })`.
 * **Where to use:** the product's social sign-in; the redirect URI must accept a form POST.
 * **Design:** Inheritance — the flow comes from {@link OidcSignInApi}; the client secret overrides its credentials
 * hook (Template Method); effect/jose signs it.
 */
export class AppleSignIn extends OidcSignInApi {
	public readonly provider = "APPLE";
	public override readonly returnsByFormPost: boolean = true;
	private readonly _teamId: string;
	private readonly _keyId: string;
	private readonly _privateKey: Redacted.Redacted;

	/**
	 * Validates the options and names Apple's endpoints.
	 *
	 * **How to use:** `new AppleSignIn({ clientId, teamId, keyId, privateKey })`.
	 * **Where to use:** {@link SocialSignInClient} builds it.
	 * **Design:** Encapsulation — the private key is kept redacted.
	 */
	public constructor(input: AppleSignInOptionsInput) {
		const options = AppleSignInOptionsSchema.parse(input);
		super("apple", options, options.clientId, {
			authorizationUrl: APPLE_AUTHORIZATION_URL,
			tokenUrl: APPLE_TOKEN_URL,
			jwksUrl: APPLE_JWKS_URL,
			issuer: APPLE_BASE_URL,
			algorithms: ["RS256"],
			scope: "name email",
		});
		this._teamId = options.teamId;
		this._keyId = options.keyId;
		this._privateKey = Redacted.make(options.privateKey);
	}

	/**
	 * Revokes a token, ending the person's grant to this app.
	 *
	 * **How to use:** `yield* apple.revokeToken(refreshToken, "refresh_token")`.
	 * **Where to use:** account deletion and unlinking, when the product kept a token.
	 * **Design:** SRP — shapes one request; nothing to read back.
	 */
	public revokeToken(token: string, kind: AppleTokenKind): SocialProgram<void> {
		return Effect.flatMap(this.clientCredentials(), (credentials: Readonly<Record<string, string>>) =>
			this.acknowledged("revokeToken", HttpClientRequest.bodyUrlParams(HttpClientRequest.post(APPLE_REVOKE_URL), { ...credentials, token, token_type_hint: kind })),
		);
	}

	/**
	 * A fresh client secret: an ES256 JWT from the team to Apple about this client, five minutes long.
	 *
	 * **How to use:** `yield* apple.clientSecret()`.
	 * **Where to use:** every token and revoke request (the kit does it); tests.
	 * **Design:** SRP — the one signed credential; a key that cannot sign is a refusal, never a crash.
	 */
	public clientSecret(): Effect.Effect<string, SocialTokenRejectedError, Signature.Signature> {
		const claims = (now: number): typeof AppleClientSecretClaims.Type => {
			const issuedAt = Math.floor(now / MS_PER_SECOND);
			return { iss: this._teamId, sub: this.clientId, aud: APPLE_BASE_URL, iat: issuedAt, exp: issuedAt + APPLE_CLIENT_SECRET_LIFETIME_SECONDS };
		};
		return Effect.all([Jwk.importPkcs8(this._privateKey, "ES256", { kid: this._keyId }), Clock.currentTimeMillis]).pipe(
			Effect.flatMap(([key, now]: readonly [Jwk.PrivateKey, number]) => Jwt.sign(AppleClientSecretClaims, claims(now), key)),
			Effect.map((token: Redacted.Redacted): string => Redacted.value(token)),
			Effect.mapError(
				(error: JoseError.JoseError | Schema.SchemaError): SocialTokenRejectedError =>
					new SocialTokenRejectedError({ provider: "apple", rejection: "CLIENT_SECRET_UNSIGNABLE", reason: error.message }),
			),
		);
	}

	/**
	 * Apple posts the answer as a form when name and email are asked for.
	 *
	 * **How to use:** called by {@link OidcSignInApi.authorizationUrl}; never directly.
	 * **Where to use:** building Apple's authorization URL.
	 * **Design:** Template Method hook.
	 */
	protected override extraAuthorizationParameters(): Readonly<Record<string, string | undefined>> {
		return { response_mode: "form_post" };
	}

	/**
	 * The signed client secret, sent in the form body.
	 *
	 * **How to use:** called by the inherited token requests and {@link AppleSignIn.revokeToken}; never directly.
	 * **Where to use:** the code exchange, the refresh and the revoke.
	 * **Design:** Template Method hook.
	 */
	protected clientCredentials(): Effect.Effect<Readonly<Record<string, string>>, SocialSignInError, Signature.Signature> {
		return Effect.map(this.clientSecret(), (secret: string) => ({ client_id: this.clientId, client_secret: secret }));
	}

	/**
	 * Apple's claims as a profile (Apple sends no name in the token; it comes once, in the first form post).
	 *
	 * **How to use:** called by {@link OidcSignInApi.profileFor}; never directly.
	 * **Where to use:** after the ID token is verified.
	 * **Design:** Template Method hook.
	 */
	protected profileOf(claims: IdTokenClaims): Effect.Effect<SocialProfile, SocialTokenRejectedError> {
		return Effect.map(parsedAs("apple", AppleIdTokenClaimsSchema, claims, "CLAIMS_INVALID"), (apple: z.output<typeof AppleIdTokenClaimsSchema>): SocialProfile => {
			const email = apple.email ?? null;
			return { provider: "APPLE", subject: apple.sub, email, emailVerified: email !== null && apple.email_verified === true, name: null, pictureUrl: null };
		});
	}
}
