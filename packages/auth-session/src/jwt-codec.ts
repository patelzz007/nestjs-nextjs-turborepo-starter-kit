// `jsonwebtoken` is CommonJS; its named export `TokenExpiredError` is not statically detectable by Node's ESM-CJS
// interop, so a named import crashes under true ESM. The default import IS module.exports (fully typed via `export =`).
import jwt from "jsonwebtoken";
import type { z } from "zod";

const { TokenExpiredError } = jwt;

/** The reason of a token whose signature, algorithm or format did not check out (the library's detail is not kept). */
export const SIGNATURE_OR_FORMAT_FAILED = "the signature or format did not check out";

/** One claim value of a token being signed: JSON (an absent optional claim is left out). */
export type JwtClaimValue = string | number | boolean | null | undefined | readonly JwtClaimValue[] | { readonly [key: string]: JwtClaimValue };

/** The claims a token is signed with (`iat` and `exp` are added on signing; the schema validates them on the way back). */
export type JwtClaims = Readonly<Record<string, JwtClaimValue>>;

/**
 * What a token verification found: its validated claims, an expired token, or an invalid one — `signature` when the
 * signature, algorithm or format failed (an attacker's token, a rotated secret), `claims` when a correctly signed token's
 * claims do not fit the schema (a deploy mismatch worth logging) — with the reason, for the log.
 */
export type JwtVerification<TPayload> =
	| { readonly kind: "valid"; readonly payload: TPayload }
	| { readonly kind: "expired" }
	| { readonly kind: "invalid"; readonly cause: "signature" | "claims"; readonly reason: string };

/**
 * Signs and verifies one kind of JSON Web Token (HS256) with one secret, its claims typed and validated by a Zod
 * schema: a token whose signature checks out but whose claims do not fit the schema is `invalid`, never trusted.
 *
 * **How to use:** `const access = new JwtCodec(AccessClaimsSchema, secret);` `await access.sign(claims, 900)`;
 * `switch ((await access.verify(token)).kind) { … }`.
 * **Where to use:** access, refresh, email verification, challenge-reference and impersonation tokens — one codec per
 * kind, each with its own secret, so one kind can never be replayed as another.
 * **Design:** SRP — one token kind; Encapsulation — the secret never leaves the instance; generic over the claims
 * schema, so every caller gets its own claim type; Adapter over `jsonwebtoken`, whose errors never leave the class.
 */
export class JwtCodec<TSchema extends z.ZodType<object>> {
	/**
	 * Keeps the claims schema and the secret.
	 *
	 * **How to use:** `new JwtCodec(RefreshClaimsSchema, config.refreshSecret)`.
	 * **Where to use:** once per token kind.
	 * **Design:** DIP — both are injected.
	 */
	public constructor(
		private readonly _schema: TSchema,
		private readonly _secret: string,
	) {}

	/**
	 * A signed token of the claims, expiring after `expiresInSeconds` (`iat` and `exp` are added). The claims may carry
	 * more than the schema reads (a nonce); verification answers only what the schema declares.
	 *
	 * **How to use:** `await codec.sign(claims, expiryToSeconds("15m"))`.
	 * **Where to use:** issuing a token.
	 * **Design:** SRP — signing only; the schema guards the way back in, where trust is decided.
	 */
	public sign(claims: JwtClaims, expiresInSeconds: number): Promise<string> {
		return Promise.resolve(jwt.sign(claims, this._secret, { expiresIn: expiresInSeconds }));
	}

	/**
	 * The token's claims when its signature and expiry check out and its claims fit the schema.
	 *
	 * **How to use:** `const result = await codec.verify(token); if (result.kind === "valid") use(result.payload);`.
	 * **Where to use:** every presented token.
	 * **Design:** SRP — verification only; total (a bad token is an answer, not an exception).
	 */
	public verify(token: string): Promise<JwtVerification<z.output<TSchema>>> {
		let decoded: string | jwt.JwtPayload;
		try {
			decoded = jwt.verify(token, this._secret);
		} catch (error: unknown) {
			return Promise.resolve(error instanceof TokenExpiredError ? { kind: "expired" } : { kind: "invalid", cause: "signature", reason: SIGNATURE_OR_FORMAT_FAILED });
		}
		const claims = this._schema.safeParse(decoded);
		return Promise.resolve(claims.success ? { kind: "valid", payload: claims.data } : { kind: "invalid", cause: "claims", reason: claims.error.message });
	}
}
