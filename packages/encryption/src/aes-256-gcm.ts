import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

import { CaughtValueSchema, caughtValueMessage } from "@kit/core/contracts";

/** AES-256-GCM, the only cipher tenant envelope encryption uses. */
const ALGORITHM = "aes-256-gcm";
/** 96-bit IV — the GCM-recommended nonce size. */
export const GCM_IV_BYTES = 12;
/** Full 128-bit authentication tag; set explicitly on cipher AND decipher so a truncated tag is rejected. */
export const GCM_AUTH_TAG_BYTES = 16;
/** AES-256 key size. */
export const AES_256_KEY_BYTES = 32;

const ENVELOPE_SEPARATOR = ":";
const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/;

/** IV, authentication tag and ciphertext of one AES-256-GCM encryption. */
export interface GcmEnvelope {
	readonly iv: Buffer;
	readonly tag: Buffer;
	readonly data: Buffer;
}

/**
 * A stored envelope that cannot be parsed or does not authenticate.
 *
 * **How to use:** catch it to tell "wrong key / tampered" from other failures.
 * **Where to use:** thrown by {@link gcmDecrypt} and {@link parseGcmEnvelope}.
 * **Design:** a typed error (Liskov: an `Error` callers can narrow with `instanceof`).
 */
export class GcmEnvelopeError extends Error {
	/**
	 * Carries what is wrong with the envelope (never key material).
	 *
	 * **How to use:** thrown by this module; never constructed by callers.
	 * **Where to use:** envelope parsing and decryption.
	 * **Design:** typed error constructor.
	 */
	public constructor(message: string) {
		super(message);
		this.name = "GcmEnvelopeError";
	}
}

/**
 * Encrypts `plaintext`. `aad` (additional authenticated data) is not stored but
 * must be passed again to decrypt — binding the ciphertext to a context such as
 * its owner, so a ciphertext copied elsewhere does not decrypt.
 *
 * **How to use:** `formatGcmEnvelope(gcmEncrypt(key, Buffer.from(secret), Buffer.from(tenantId)))`.
 * **Where to use:** encrypting a secret at rest (a fresh random IV every call).
 * **Design:** pure function over the platform cipher (no state, no key handling).
 */
export function gcmEncrypt(key: Buffer, plaintext: Buffer, aad?: Buffer): GcmEnvelope {
	const iv = randomBytes(GCM_IV_BYTES);
	const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: GCM_AUTH_TAG_BYTES });
	if (aad !== undefined) {
		cipher.setAAD(aad);
	}
	const data = Buffer.concat([cipher.update(plaintext), cipher.final()]);
	return { iv, tag: cipher.getAuthTag(), data };
}

/**
 * Decrypts and authenticates; throws when the tag does not verify (wrong key, wrong `aad`, or tampered data).
 *
 * **How to use:** `gcmDecrypt(key, parseGcmEnvelope(stored), Buffer.from(tenantId)).toString("utf8")`.
 * **Where to use:** reading a secret encrypted with {@link gcmEncrypt}.
 * **Design:** pure function; refuses short tags before decrypting.
 */
export function gcmDecrypt(key: Buffer, envelope: GcmEnvelope, aad?: Buffer): Buffer {
	if (envelope.iv.length !== GCM_IV_BYTES || envelope.tag.length !== GCM_AUTH_TAG_BYTES) {
		throw new GcmEnvelopeError("Malformed envelope: unexpected IV or authentication tag length");
	}
	const decipher = createDecipheriv(ALGORITHM, key, envelope.iv, { authTagLength: GCM_AUTH_TAG_BYTES });
	decipher.setAuthTag(envelope.tag);
	if (aad !== undefined) {
		decipher.setAAD(aad);
	}
	try {
		return Buffer.concat([decipher.update(envelope.data), decipher.final()]);
	} catch (error) {
		throw new GcmEnvelopeError(`Envelope failed authentication: ${caughtValueMessage(CaughtValueSchema.safeParse(error).data)}`);
	}
}

/**
 * `iv:tag:data`, each part standard base64.
 *
 * **How to use:** store `formatGcmEnvelope(gcmEncrypt(…))` in a text column.
 * **Where to use:** persisting an envelope.
 * **Design:** pure serializer (inverse of {@link parseGcmEnvelope}).
 */
export function formatGcmEnvelope(envelope: GcmEnvelope): string {
	return [envelope.iv, envelope.tag, envelope.data].map((part: Buffer): string => part.toString("base64")).join(ENVELOPE_SEPARATOR);
}

/**
 * The envelope of a stored `iv:tag:data` string; a malformed one throws {@link GcmEnvelopeError}.
 *
 * **How to use:** `gcmDecrypt(key, parseGcmEnvelope(row.secret))`.
 * **Where to use:** reading a persisted envelope.
 * **Design:** pure parser (inverse of {@link formatGcmEnvelope}).
 */
export function parseGcmEnvelope(serialized: string): GcmEnvelope {
	const parts: string[] = serialized.split(ENVELOPE_SEPARATOR);
	const [iv, tag, data] = parts;
	if (parts.length !== 3 || iv === undefined || tag === undefined || data === undefined || !parts.every((part: string): boolean => BASE64_PATTERN.test(part))) {
		throw new GcmEnvelopeError("Malformed envelope: expected base64 iv:tag:ciphertext");
	}
	return { iv: Buffer.from(iv, "base64"), tag: Buffer.from(tag, "base64"), data: Buffer.from(data, "base64") };
}
