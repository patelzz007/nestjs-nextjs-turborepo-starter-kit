import { sign } from "node:crypto";

import { VendorApi, type VendorCallError, type VendorCallOptions } from "@kit/effect";
import { Effect } from "effect";
import { HttpClientRequest, type HttpClient } from "effect/http";
import { z } from "zod";

import { FCM_SCOPE, GOOGLE_TOKEN_URL, type GoogleServiceAccount } from "./fcm-options";

const MS_PER_SECOND = 1_000;
/** How long a signed assertion is valid (Google's maximum: one hour). */
const ASSERTION_LIFETIME_SECONDS = 3_600;
/** A token is renewed this long before it expires, so a send never carries one that lapses in flight. */
const RENEWAL_MARGIN_MS = 5 * 60 * MS_PER_SECOND;
const JWT_BEARER_GRANT = "urn:ietf:params:oauth:grant-type:jwt-bearer";

/** Google's answer to a token exchange. */
const AccessTokenSchema = z.object({ access_token: z.string().min(1), expires_in: z.number().int().positive() });

/**
 * A value in base64url (JWT encoding).
 *
 * **Design:** SRP — one encoding.
 */
function base64Url(value: Buffer | string): string {
	return Buffer.from(value).toString("base64url");
}

/**
 * The service account's OAuth 2.0 access tokens for FCM: a JWT signed with the account's private key (RS256) is
 * exchanged at Google's token endpoint, and the token is reused until five minutes before it expires.
 *
 * **How to use:** `const token = yield* tokens.accessToken();` (FcmApi does it per send).
 * **Where to use:** inside the FCM kit; any Google API with the same flow could reuse it with its own scope.
 * **Design:** Inheritance — the exchange runs under `VendorApi`'s policy and parsing; Encapsulation — the private key
 * and the cached token never leave the instance; DIP — the clock is injected.
 */
export class GoogleAccessTokens extends VendorApi {
	private _cached: { readonly token: string; readonly renewAt: number } | null = null;

	/**
	 * Keeps the account, the scope and the clock.
	 *
	 * **How to use:** `new GoogleAccessTokens(policy, account)`.
	 * **Where to use:** {@link FcmClient} builds it.
	 * **Design:** DIP — the clock defaults to `Date.now` and can be replaced in tests.
	 */
	public constructor(
		policy: VendorCallOptions,
		private readonly _account: GoogleServiceAccount,
		private readonly _now: () => number = Date.now,
		private readonly _scope: string = FCM_SCOPE,
	) {
		super("google-oauth", policy);
	}

	/**
	 * A valid access token: the cached one, or a new one from the token endpoint.
	 *
	 * **How to use:** `yield* tokens.accessToken()`.
	 * **Where to use:** before each authenticated call.
	 * **Design:** SRP — caching around one exchange; lazy (`Effect.suspend`), so the clock is read when it runs.
	 */
	public accessToken(): Effect.Effect<string, VendorCallError, HttpClient.HttpClient> {
		return Effect.suspend(() => {
			const now = this._now();
			if (this._cached !== null && now < this._cached.renewAt) {
				return Effect.succeed(this._cached.token);
			}
			const request = HttpClientRequest.bodyUrlParams(HttpClientRequest.post(GOOGLE_TOKEN_URL), { grant_type: JWT_BEARER_GRANT, assertion: this.assertion(now) });
			return this.json("getAccessToken", request, AccessTokenSchema).pipe(
				Effect.map((answer): string => {
					this._cached = { token: answer.access_token, renewAt: now + answer.expires_in * MS_PER_SECOND - RENEWAL_MARGIN_MS };
					return answer.access_token;
				}),
			);
		});
	}

	/**
	 * The signed JWT the token endpoint exchanges.
	 *
	 * **Design:** SRP — builds and signs one assertion.
	 */
	private assertion(now: number): string {
		const issuedAt = Math.floor(now / MS_PER_SECOND);
		const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
		const claims = base64Url(
			JSON.stringify({ iss: this._account.client_email, scope: this._scope, aud: GOOGLE_TOKEN_URL, iat: issuedAt, exp: issuedAt + ASSERTION_LIFETIME_SECONDS }),
		);
		const signature = sign("sha256", Buffer.from(`${header}.${claims}`), this._account.private_key);
		return `${header}.${claims}.${base64Url(signature)}`;
	}
}
