import { VendorApi, VendorResponseInvalidError, type VendorCallError, type VendorCallOptions } from "@kit/effect";
import { Clock, Effect, Schema } from "effect";
import type { Signature } from "effect/crypto";
import { HttpClientRequest, type HttpClient } from "effect/http";
import { Jwks, Jwt, type JoseError, type Jwk } from "effect/jose";

import { SocialTokenRejectedError, type SocialSignInError } from "../social-sign-in-errors";

/** Milliseconds in a minute. */
const MS_PER_MINUTE = 60_000;

/** Minutes a fetched key set is trusted before it is fetched again (providers rotate keys over days, not minutes). */
const KEY_SET_TTL_MINUTES = 60;

/** How long a fetched key set is used before it is fetched again. */
export const KEY_SET_TTL_MS = KEY_SET_TTL_MINUTES * MS_PER_MINUTE;

/** The shortest gap between two fetches caused by an unknown `kid`, so a forged `kid` cannot make us hammer the provider. */
export const KEY_SET_REFRESH_COOLDOWN_MS = MS_PER_MINUTE;

/** Seconds of clock skew allowed on `exp`, `nbf` and `iat` between us and the provider. */
const CLOCK_TOLERANCE_SECONDS = 60;

/** Milliseconds in a second. */
const MS_PER_SECOND = 1000;

/** The longest ID token read at all (effect/jose asks for an application limit before verification); real ones are ~1–2 KiB. */
export const MAX_ID_TOKEN_LENGTH = 16_384;

/**
 * The claims of a verified ID token, as JSON, with the `nonce` every token issued to this kit must echo (OpenID Connect
 * Core §3.1.3.7: required when the request sent one, and the kit always does); each provider reads the rest with Zod.
 */
const IdTokenClaims = Schema.StructWithRest(Schema.Struct({ nonce: Schema.String }), [Schema.Record(Schema.String, Schema.Json)]);
export type IdTokenClaims = typeof IdTokenClaims.Type;

/** A key set and when it was fetched. */
interface CachedKeySet {
	readonly keySet: Jwks.KeySet;
	readonly fetchedAt: number;
}

/**
 * A provider's published signing keys (its JWKS URL), fetched over the kit's HTTP client and kept for an hour. An
 * unknown `kid` (the provider rotated its keys) triggers one early fetch, at most once a minute.
 *
 * **How to use:** `new JwksKeySource("google", GOOGLE_JWKS_URL, options)`; `yield* source.current()`, or
 * `yield* source.refreshed()` after a `KeyNotFound`.
 * **Where to use:** inside {@link IdTokenVerifier}; one per provider client.
 * **Design:** Inheritance — the call policy and transport come from `VendorApi` (DRY); Encapsulation — the cache is
 * private; SRP — keys only, verification is {@link IdTokenVerifier}'s.
 */
export class JwksKeySource extends VendorApi {
	private _cached: CachedKeySet | null = null;
	private readonly _vendorName: string;

	/**
	 * Keeps the URL and the call policy.
	 *
	 * **How to use:** `new JwksKeySource(vendor, url, options)`.
	 * **Where to use:** provider constructors.
	 * **Design:** DIP — the policy is injected.
	 */
	public constructor(
		vendor: string,
		private readonly _url: string,
		options: VendorCallOptions,
	) {
		super(vendor, options);
		this._vendorName = vendor;
	}

	/**
	 * The key set, fetched when there is none yet or it is older than {@link KEY_SET_TTL_MS}.
	 *
	 * **How to use:** `const keySet = yield* source.current();`.
	 * **Where to use:** before verifying a token.
	 * **Design:** SRP — the freshness rule.
	 */
	public current(): Effect.Effect<Jwks.KeySet, VendorCallError, HttpClient.HttpClient> {
		return Effect.flatMap(Clock.currentTimeMillis, (now: number): Effect.Effect<Jwks.KeySet, VendorCallError, HttpClient.HttpClient> => {
			const cached = this._cached;
			return cached !== null && now - cached.fetchedAt < KEY_SET_TTL_MS ? Effect.succeed(cached.keySet) : this.fetch(now);
		});
	}

	/**
	 * The key set fetched again, unless it was fetched less than {@link KEY_SET_REFRESH_COOLDOWN_MS} ago.
	 *
	 * **How to use:** after a token named a `kid` the cached set does not have.
	 * **Where to use:** {@link IdTokenVerifier}.
	 * **Design:** SRP — the rotation rule, rate-limited.
	 */
	public refreshed(): Effect.Effect<Jwks.KeySet, VendorCallError, HttpClient.HttpClient> {
		return Effect.flatMap(Clock.currentTimeMillis, (now: number): Effect.Effect<Jwks.KeySet, VendorCallError, HttpClient.HttpClient> => {
			const cached = this._cached;
			return cached !== null && now - cached.fetchedAt < KEY_SET_REFRESH_COOLDOWN_MS ? Effect.succeed(cached.keySet) : this.fetch(now);
		});
	}

	/**
	 * Fetches and decodes the key set with effect/jose's own `KeySet` schema, and caches it.
	 *
	 * **Design:** SRP — one fetch path for both entry points (DRY).
	 */
	private fetch(now: number): Effect.Effect<Jwks.KeySet, VendorCallError, HttpClient.HttpClient> {
		const vendor = this._vendorName;
		return this.text("getKeys", HttpClientRequest.get(this._url)).pipe(
			Effect.flatMap((body: string) =>
				Effect.mapError(
					Schema.decodeUnknownEffect(Schema.fromJsonString(Jwks.KeySet))(body),
					(error: Schema.SchemaError) => new VendorResponseInvalidError({ vendor, operation: "getKeys", reason: error.message }),
				),
			),
			Effect.tap((keySet: Jwks.KeySet) =>
				Effect.sync((): void => {
					this._cached = { keySet, fetchedAt: now };
				}),
			),
		);
	}
}

/** What an ID token must say to be accepted. */
export interface IdTokenPolicy {
	/** The `iss` values accepted; `null` when the provider checks the issuer itself (Microsoft's multi-tenant one). */
	readonly issuer: string | readonly string[] | null;
	/** Our client id: the token must be addressed to us. */
	readonly audience: string;
	readonly algorithms: readonly Jwk.AsymmetricAlgorithm[];
	/** The nonce of the attempt; the token must carry it (no replayed tokens). */
	readonly nonce: string;
}

/**
 * Verifies a provider's ID token: its signature against the provider's published keys, its issuer, audience and
 * lifetime (one minute of skew), and its nonce. Anything wrong is a {@link SocialTokenRejectedError}, never a crash.
 *
 * **How to use:** `const claims = yield* verifier.verify(idToken, { issuer, audience: clientId, algorithms: ["RS256"], nonce });`.
 * **Where to use:** the OpenID Connect providers (Google, Apple, Microsoft).
 * **Design:** Composition — keys come from a {@link JwksKeySource}; SRP — verification only, each provider reads its
 * own claims; effect/jose does the cryptography (decision: Effect at the vendor edge).
 */
export class IdTokenVerifier {
	/**
	 * Keeps the provider's name and key source.
	 *
	 * **How to use:** `new IdTokenVerifier("google", keys)`.
	 * **Where to use:** provider constructors.
	 * **Design:** DIP — the key source is injected.
	 */
	public constructor(
		private readonly _provider: string,
		private readonly _keys: JwksKeySource,
	) {}

	/**
	 * The token's claims when it checks out.
	 *
	 * **How to use:** `yield* verifier.verify(token, policy)`.
	 * **Where to use:** after the code exchange.
	 * **Design:** SRP — composes length check, key lookup with one rotation retry, verification and the nonce check.
	 */
	public verify(token: string, policy: IdTokenPolicy): Effect.Effect<IdTokenClaims, SocialSignInError, HttpClient.HttpClient | Signature.Signature> {
		const provider = this._provider;
		const keys = this._keys;
		if (token.length > MAX_ID_TOKEN_LENGTH) {
			return Effect.fail(new SocialTokenRejectedError({ provider, rejection: "ID_TOKEN_INVALID", reason: "the ID token is too long" }));
		}
		const rejected = (rejection: "ID_TOKEN_INVALID" | "CLAIMS_INVALID", reason: string): SocialTokenRejectedError =>
			new SocialTokenRejectedError({ provider, rejection, reason });
		// The claims when the token checks out against `keySet`; `null` when no key in it has the token's `kid`.
		const verifyWith = (keySet: Jwks.KeySet): Effect.Effect<IdTokenClaims | null, SocialTokenRejectedError, Signature.Signature> =>
			Effect.flatMap(Jwks.makeLocal(keySet), (service: Jwks.Jwks["Service"]) =>
				Jwt.verifyWithKeySet(IdTokenClaims, token, {
					issuer: policy.issuer ?? undefined,
					audience: policy.audience,
					algorithms: policy.algorithms,
					clockTolerance: CLOCK_TOLERANCE_SECONDS * MS_PER_SECOND,
					requiredClaims: ["sub", "exp", "iat"],
				}).pipe(
					Effect.provideService(Jwks.Jwks, service),
					Effect.map((verified: Jwt.Verified<IdTokenClaims>): IdTokenClaims | null => verified.claims),
					Effect.catchTag("JoseError", (error: JoseError.JoseError) =>
						error.reason._tag === "KeyNotFound" ? Effect.succeed(null) : Effect.fail(rejected("ID_TOKEN_INVALID", error.message)),
					),
					Effect.catchTag("SchemaError", (error: Schema.SchemaError) => Effect.fail(rejected("CLAIMS_INVALID", error.message))),
				),
			);
		return keys.current().pipe(
			Effect.flatMap((keySet: Jwks.KeySet) => verifyWith(keySet)),
			// The provider may have rotated its keys since we fetched them: fetch once more (rate-limited) and retry.
			Effect.flatMap((claims: IdTokenClaims | null): Effect.Effect<IdTokenClaims | null, SocialSignInError, HttpClient.HttpClient | Signature.Signature> =>
				claims === null ? Effect.flatMap(keys.refreshed(), (keySet: Jwks.KeySet) => verifyWith(keySet)) : Effect.succeed(claims),
			),
			Effect.flatMap((claims: IdTokenClaims | null) => {
				if (claims === null) {
					return Effect.fail(rejected("ID_TOKEN_INVALID", "no published key matches the token's key id"));
				}
				return claims.nonce === policy.nonce
					? Effect.succeed(claims)
					: Effect.fail(new SocialTokenRejectedError({ provider, rejection: "NONCE_MISMATCH", reason: "the ID token does not carry this sign-in's nonce" }));
			}),
		);
	}
}
