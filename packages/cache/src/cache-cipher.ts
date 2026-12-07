// ============================================
// cache-cipher.ts — personal data is encrypted inside the shared store
// ============================================
// AES-256-GCM with a versioned key ring: the highest version encrypts, and the version is part of the cache key
// (`cache-keys.ts`), so a rotation turns old entries into misses. The full key is the additional authenticated data:
// a ciphertext copied to another key does not decrypt.
//
// Design: Strategy (`CacheCipher` port; `GcmCacheCipher` the one implementation — OCP for another algorithm).

import { formatGcmEnvelope, gcmDecrypt, gcmEncrypt, parseGcmEnvelope } from "@kit/encryption";

/** Encrypts cached values bound to their key. */
export interface CacheCipher {
	/** The version that encrypts, part of every encrypted cache key. */
	readonly keyVersion: number;
	encrypt(plaintext: string, key: string): string;
	/** Throws when the value does not authenticate (wrong key, tampered, copied). */
	decrypt(ciphertext: string, key: string): string;
}

/**
 * AES-256-GCM over the highest version of a base64 key ring.
 *
 * **How to use:** `new GcmCacheCipher({ 1: "<base64 32 bytes>", 2: "<base64 32 bytes>" })`.
 * **Where to use:** the `cipher` option of `TieredAppCache`, when a cache key ring is configured.
 * **Design:** Strategy implementation; the key never leaves the instance (encapsulation).
 */
export class GcmCacheCipher implements CacheCipher {
	public readonly keyVersion: number;
	private readonly _key: Buffer;

	/**
	 * **How to use:** `new GcmCacheCipher(keyRing)` — versions as numbers, keys as base64 of 32 bytes.
	 * **Where to use:** the product's cache factory, when a key ring is configured.
	 * **Design:** fails at construction (boot), never on the first cached read.
	 */
	public constructor(keys: Readonly<Record<number, string>>) {
		const versions = Object.keys(keys).map(Number);
		this.keyVersion = Math.max(...versions);
		const material = keys[this.keyVersion];
		if (material === undefined) {
			throw new Error("The cache key ring has no key for its highest version");
		}
		this._key = Buffer.from(material, "base64");
	}

	/**
	 * Encrypts `plaintext` bound to `key`.
	 *
	 * **How to use:** called by the cache engine.
	 * **Where to use:** the cache engine, before a shared-store write.
	 * **Design:** part of the {@link CacheCipher} strategy.
	 */
	public encrypt(plaintext: string, key: string): string {
		return formatGcmEnvelope(gcmEncrypt(this._key, Buffer.from(plaintext, "utf8"), Buffer.from(key, "utf8")));
	}

	/**
	 * Decrypts a value stored under `key`; throws when it does not authenticate.
	 *
	 * **How to use:** called by the cache engine.
	 * **Where to use:** the cache engine, after a shared-store read.
	 * **Design:** part of the {@link CacheCipher} strategy.
	 */
	public decrypt(ciphertext: string, key: string): string {
		return gcmDecrypt(this._key, parseGcmEnvelope(ciphertext), Buffer.from(key, "utf8")).toString("utf8");
	}
}
