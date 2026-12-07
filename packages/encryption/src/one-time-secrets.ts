import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

/** Random bytes in a one-time token by default: 256 bits, written as 64 hex characters. */
export const ONE_TIME_TOKEN_BYTES = 32;
/** A numeric code draws each digit from 0–9. */
const DECIMAL_DIGITS = 10;
/** The at-rest digest form of a one-time token: lowercase hex SHA-256. */
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/u;

/**
 * A cryptographically random token in hex (64 characters for the default 32 bytes).
 *
 * **How to use:** `const token = randomToken();` — send it once (in a link, a cookie), store {@link tokenDigest} of it.
 * **Where to use:** password reset tokens, magic links, verification ids, OAuth `state` and `nonce`.
 * **Design:** SRP — one secret; the strength is the caller's to raise, never to lower below 128 bits by default.
 */
export function randomToken(bytes: number = ONE_TIME_TOKEN_BYTES): string {
	return randomBytes(bytes).toString("hex");
}

/**
 * The deterministic SHA-256 digest (lowercase hex) of a one-time secret: what is stored and looked up by, so a leaked
 * table holds no usable token. A fast digest is right for a high-entropy secret (unlike a password).
 *
 * **How to use:** `where: { tokenHash: tokenDigest(presented) }`.
 * **Where to use:** storing and finding one-time tokens and refresh tokens.
 * **Design:** SRP — one digest rule (DRY across every one-time secret).
 */
export function tokenDigest(secret: string): string {
	return createHash("sha256").update(secret).digest("hex");
}

/**
 * Whether a stored value is a {@link tokenDigest} (rows written before digests were used are not).
 *
 * **How to use:** `if (!isTokenDigest(row.hash)) forceSignIn();`.
 * **Where to use:** migrating away from an older at-rest form.
 * **Design:** SRP — one format check.
 */
export function isTokenDigest(stored: string): boolean {
	return SHA256_HEX_PATTERN.test(stored);
}

/**
 * Constant-time string comparison: both sides are hashed to a fixed length first, so unequal lengths do not
 * short-circuit and the timing reveals nothing.
 *
 * **How to use:** `secureEquals(tokenDigest(presented), row.tokenHash)`.
 * **Where to use:** every comparison of a secret, signature or digest.
 * **Design:** SRP — the one comparison rule.
 */
export function secureEquals(a: string, b: string): boolean {
	return timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());
}

/**
 * A numeric one-time code of `length` uniformly random digits (leading zeros kept).
 *
 * **How to use:** `numericCode(6)` → `"048213"`.
 * **Where to use:** login verification codes, OTPs sent by email or SMS.
 * **Design:** SRP — one code; `randomInt` avoids modulo bias.
 */
export function numericCode(length: number): string {
	return Array.from({ length }, (): string => String(randomInt(0, DECIMAL_DIGITS))).join("");
}
