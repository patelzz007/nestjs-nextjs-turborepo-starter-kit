// ============================================
// credentials.ts — issuing an API key and the one stored form of it
// ============================================
// Design: pure functions (Single Responsibility: mint and hash only; storage is the product's). The random source is
// injectable through `ApiKeyFormat.secret` (Dependency Inversion), so tests issue deterministic keys.

import { createHash, randomBytes } from "node:crypto";

/** Random bytes in a generated key's secret part. */
export const API_KEY_SECRET_BYTES = 128;

/** A freshly issued key: shown to its owner once, then only its hash and display prefix are kept. */
export interface IssuedApiKey {
	readonly plaintext: string;
	/** Lowercase hex SHA-256 of the plaintext: what is stored and looked up. */
	readonly hash: string;
	/** The leading characters kept to show which key is which (never enough to use it). */
	readonly prefix: string;
}

/** How keys look. */
export interface ApiKeyFormat {
	/** Fixed start of every key (`mk_live_`), so a leaked key is recognisable to secret scanners. */
	readonly plaintextPrefix: string;
	/** Characters of the plaintext kept as its display prefix. */
	readonly displayPrefixLength: number;
	/** The random part; defaults to {@link randomApiKeySecret}. */
	readonly secret?: () => string;
}

/**
 * {@link API_KEY_SECRET_BYTES} random bytes (CSPRNG) as one-line base64.
 *
 * **How to use:** the default `secret` of {@link issueApiKey}; call it directly only for a custom format.
 * **Where to use:** key issuance.
 * **Design:** pure function over the platform CSPRNG.
 */
export function randomApiKeySecret(): string {
	return randomBytes(API_KEY_SECRET_BYTES).toString("base64");
}

/**
 * The stored form of a key: lowercase hex SHA-256 of its UTF-8 plaintext (a high-entropy key needs no slow hash).
 *
 * **How to use:** `repository.findByHash(hashApiKey(presented))`.
 * **Where to use:** when storing an issued key and when looking a presented one up.
 * **Design:** pure function — one hashing rule for both sides.
 */
export function hashApiKey(plaintext: string): string {
	return createHash("sha256").update(plaintext, "utf8").digest("hex");
}

/**
 * A new key of `format`, with the hash and display prefix to store.
 *
 * **How to use:** `const { plaintext, hash, prefix } = issueApiKey({ plaintextPrefix: "mk_live_", displayPrefixLength: 12 })`;
 * show `plaintext` once, store `hash` and `prefix`.
 * **Where to use:** the "create API key" use case.
 * **Design:** Factory function; the secret source is a Strategy (`format.secret`).
 */
export function issueApiKey(format: ApiKeyFormat): IssuedApiKey {
	const secret = (format.secret ?? randomApiKeySecret)();
	const plaintext = `${format.plaintextPrefix}${secret}`;
	return { plaintext, hash: hashApiKey(plaintext), prefix: plaintext.slice(0, format.displayPrefixLength) };
}
