import { VendorApi, type VendorCallOptions } from "@kit/effect";
import { Effect } from "effect";
import type { Signature } from "effect/crypto";
import { HttpClientRequest } from "effect/http";
import type { Jwk } from "effect/jose";

import type { SocialProvider } from "../contracts/index";
import { SocialTokenRejectedError, type SocialSignInError } from "../social-sign-in-errors";
import type { SocialProfile } from "../social-profile";
import { IdTokenVerifier, JwksKeySource, type IdTokenClaims } from "./id-token-verifier";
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

/** Where an OpenID Connect provider lives and what its tokens look like. */
export interface OidcEndpoints {
	readonly authorizationUrl: string;
	readonly tokenUrl: string;
	readonly jwksUrl: string;
	/** Accepted `iss` values, or `null` when the subclass checks the issuer itself ({@link OidcSignInApi.issuerProblem}). */
	readonly issuer: string | readonly string[] | null;
	readonly algorithms: readonly Jwk.AsymmetricAlgorithm[];
	readonly scope: string;
}

/**
 * The OpenID Connect authorization-code flow with PKCE, written once: the authorization URL, the code exchange, the
 * refresh, and the ID token's verification (signature, issuer, audience, lifetime, nonce). A provider subclass names
 * its endpoints, how it authenticates to the token endpoint, its extra URL parameters, and how its claims become a
 * {@link SocialProfile}.
 *
 * **How to use:** `class GoogleSignIn extends OidcSignInApi { … }`; products use the subclasses.
 * **Where to use:** Google, Apple and Microsoft; a new OpenID Connect provider is one more subclass.
 * **Design:** Template Method — the flow is fixed here and the steps that vary are abstract or overridable (OCP);
 * Inheritance from `VendorApi` for the call policy (DRY); Composition — the ID token is checked by an
 * {@link IdTokenVerifier}.
 */
export abstract class OidcSignInApi extends VendorApi implements SocialSignInProvider {
	public abstract readonly provider: SocialProvider;
	public readonly returnsByFormPost: boolean = false;
	private readonly _verifier: IdTokenVerifier;

	/**
	 * Keeps the endpoints and the client id, and builds the key source and verifier.
	 *
	 * **How to use:** `super("google", options, options.clientId, GOOGLE_ENDPOINTS)` from a subclass.
	 * **Where to use:** subclass constructors.
	 * **Design:** DIP — the call policy is injected.
	 */
	protected constructor(
		private readonly _vendorName: string,
		options: VendorCallOptions,
		protected readonly clientId: string,
		protected readonly endpoints: OidcEndpoints,
	) {
		super(_vendorName, options);
		this._verifier = new IdTokenVerifier(_vendorName, new JwksKeySource(_vendorName, endpoints.jwksUrl, options));
	}

	/**
	 * The URL that sends the person to the provider: response type `code`, PKCE S256, `state`, `nonce`, the scope, and
	 * the subclass's extras.
	 *
	 * **How to use:** `provider.authorizationUrl({ redirectUri, state, codeChallenge, nonce })`.
	 * **Where to use:** starting a sign-in.
	 * **Design:** Template Method — the common parameters here, {@link OidcSignInApi.extraAuthorizationParameters} varies.
	 */
	public authorizationUrl(request: SocialAuthorizationRequest): string {
		return authorizationUrlOf(this.endpoints.authorizationUrl, {
			client_id: this.clientId,
			redirect_uri: request.redirectUri,
			response_type: "code",
			scope: this.endpoints.scope,
			state: request.state,
			nonce: request.nonce,
			code_challenge: request.codeChallenge,
			code_challenge_method: "S256",
			login_hint: request.loginHint,
			...this.extraAuthorizationParameters(),
		});
	}

	/**
	 * Exchanges the code (with the PKCE verifier) for tokens. A refused code is `CODE_REJECTED`.
	 *
	 * **How to use:** `yield* provider.exchangeCode({ code, codeVerifier, redirectUri, nonce })`.
	 * **Where to use:** inside {@link OidcSignInApi.profileFor}; directly when the product needs the provider's tokens.
	 * **Design:** Template Method — the client's credentials come from {@link OidcSignInApi.clientCredentials}.
	 */
	public exchangeCode(exchange: SocialCodeExchange): SocialProgram<OAuthTokenResponse> {
		return this.tokenRequest("exchangeCode", {
			grant_type: "authorization_code",
			code: exchange.code,
			redirect_uri: exchange.redirectUri,
			code_verifier: exchange.codeVerifier,
		});
	}

	/**
	 * A new access token from a refresh token (only issued when the product asked for offline access).
	 *
	 * **How to use:** `yield* provider.refreshAccessToken(refreshToken)`.
	 * **Where to use:** products that call the provider's APIs on the person's behalf later.
	 * **Design:** SRP — shapes one grant.
	 */
	public refreshAccessToken(refreshToken: string): SocialProgram<OAuthTokenResponse> {
		return this.tokenRequest("refreshAccessToken", { grant_type: "refresh_token", refresh_token: refreshToken });
	}

	/**
	 * The verified claims of an ID token issued for `nonce`, with the subclass's issuer check.
	 *
	 * **How to use:** `yield* provider.verifyIdToken(idToken, nonce)`.
	 * **Where to use:** inside {@link OidcSignInApi.profileFor}; a phone's native sign-in hands over an ID token directly.
	 * **Design:** Composition — the verifier does the cryptography; Template Method — {@link OidcSignInApi.issuerProblem}.
	 */
	public verifyIdToken(idToken: string, nonce: string): SocialProgram<IdTokenClaims> {
		const provider = this._vendorName;
		return this._verifier.verify(idToken, { issuer: this.endpoints.issuer, audience: this.clientId, algorithms: this.endpoints.algorithms, nonce }).pipe(
			Effect.flatMap((claims: IdTokenClaims) => {
				const problem = this.issuerProblem(claims);
				return problem === null ? Effect.succeed(claims) : Effect.fail(new SocialTokenRejectedError({ provider, rejection: "ISSUER_MISMATCH", reason: problem }));
			}),
		);
	}

	/**
	 * The person behind a code: exchange it, verify the ID token, read the claims.
	 *
	 * **How to use:** `yield* provider.profileFor(exchange)` or `client.profile("GOOGLE", exchange)`.
	 * **Where to use:** completing a sign-in.
	 * **Design:** Template Method — the fixed sequence; {@link OidcSignInApi.profileOf} varies.
	 */
	public profileFor(exchange: SocialCodeExchange): SocialProgram<SocialProfile> {
		const provider = this._vendorName;
		return this.exchangeCode(exchange).pipe(
			Effect.flatMap((tokens: OAuthTokenResponse) =>
				tokens.id_token === undefined
					? Effect.fail(new SocialTokenRejectedError({ provider, rejection: "ID_TOKEN_INVALID", reason: "the token answer has no ID token" }))
					: this.verifyIdToken(tokens.id_token, exchange.nonce),
			),
			Effect.flatMap((claims: IdTokenClaims) => this.profileOf(claims)),
		);
	}

	/**
	 * Parameters this provider adds to the authorization URL (`prompt`, `response_mode`, a hosted domain).
	 *
	 * **How to use:** implement; return `{}` for none.
	 * **Where to use:** subclasses.
	 * **Design:** Template Method hook (abstract: every provider adds its own).
	 */
	protected abstract extraAuthorizationParameters(): Readonly<Record<string, string | undefined>>;

	/**
	 * Why the token's issuer is wrong, or `null`; the default trusts the `issuer` the endpoints name (already checked).
	 *
	 * **How to use:** override when the issuer depends on the token (Microsoft's `{tenantid}`).
	 * **Where to use:** subclasses.
	 * **Design:** Template Method hook.
	 */
	protected issuerProblem(_claims: IdTokenClaims): string | null {
		return null;
	}

	/**
	 * How this client proves itself to the token endpoint (a client secret, or Apple's signed JWT).
	 *
	 * **Design:** Template Method hook; Effect so a signature can be computed.
	 */
	protected abstract clientCredentials(): Effect.Effect<Readonly<Record<string, string>>, SocialSignInError, Signature.Signature>;

	/**
	 * The claims as a profile.
	 *
	 * **Design:** Template Method hook; each provider documents different claims.
	 */
	protected abstract profileOf(claims: IdTokenClaims): Effect.Effect<SocialProfile, SocialTokenRejectedError>;

	/**
	 * One form-encoded token request with the client's credentials.
	 *
	 * **Design:** SRP — both grants share it (DRY).
	 */
	private tokenRequest(operation: string, grant: Readonly<Record<string, string>>): SocialProgram<OAuthTokenResponse> {
		return Effect.flatMap(this.clientCredentials(), (credentials: Readonly<Record<string, string>>) =>
			codeRejectionOf(
				this._vendorName,
				this.json(operation, HttpClientRequest.bodyUrlParams(HttpClientRequest.post(this.endpoints.tokenUrl), { ...grant, ...credentials }), OAuthTokenResponseSchema),
			),
		);
	}
}
