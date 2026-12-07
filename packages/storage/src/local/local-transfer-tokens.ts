// ============================================
// local/local-transfer-tokens.ts — the local driver's presigned-URL equivalent
// ============================================
// Design: one class with a private per-process key (encapsulation), a strict discriminated union per operation (a
// download token can never be spent as an upload), constant-time comparison, injectable clock (DIP, testable).
// Which media types a product admits is the product's rule: it checks before signing (see the adapter's
// `admitUploadMimeType`), so the token carries any non-empty type.

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { z } from "zod";

/** HMAC-SHA256 key length (bytes). */
const SIGNING_KEY_BYTES = 32;
/** Milliseconds in one second (token lifetimes are given in seconds). */
const MS_PER_SECOND = 1_000;
/** URL-safe, unpadded: a token goes into a query string and a form field unchanged. */
const TOKEN_ENCODING = "base64url";
/** Between the encoded payload and its signature. */
const TOKEN_SEPARATOR = ".";
/** Hex characters of a SHA-256 digest. */
const SHA256_HEX_LENGTH = 64;
/** A token is exactly `payload.signature`. */
const TOKEN_PART_COUNT = 2;

/** How a download is presented: shown in the browser, or saved. */
const DownloadDispositionSchema = z.enum(["inline", "attachment"]);

const DownloadTokenPayloadSchema = z
	.object({
		operation: z.literal("download"),
		fileId: z.string().min(1),
		container: z.string().min(1),
		path: z.string().min(1),
		expiresAt: z.number().int().positive(),
		disposition: DownloadDispositionSchema.nullable(),
		fileName: z.string().min(1).nullable(),
	})
	.strict();

const UploadTokenPayloadSchema = z
	.object({
		operation: z.literal("upload"),
		fileId: z.string().min(1),
		container: z.string().min(1),
		path: z.string().min(1),
		expiresAt: z.number().int().positive(),
		maxBytes: z.number().int().positive(),
		mimeType: z.string().min(1),
		checksumSha256: z.string().length(SHA256_HEX_LENGTH),
	})
	.strict();

const LocalTransferTokenPayloadSchema = z.discriminatedUnion("operation", [DownloadTokenPayloadSchema, UploadTokenPayloadSchema]);

/** What a verified download token grants. */
export type LocalDownloadTokenPayload = z.output<typeof DownloadTokenPayloadSchema>;
/** What a verified upload token grants. */
export type LocalUploadTokenPayload = z.output<typeof UploadTokenPayloadSchema>;
type LocalTransferTokenPayload = z.output<typeof LocalTransferTokenPayloadSchema>;

/** Why a token was refused. */
export type LocalTransferTokenRejection = "MALFORMED" | "BAD_SIGNATURE" | "EXPIRED" | "WRONG_OPERATION";

/**
 * A transfer token was refused; `reason` says why.
 *
 * **How to use:** `catch (error) { if (error instanceof LocalTransferTokenError) → 403 }`.
 * **Where to use:** the product's local upload / download endpoints.
 * **Design:** Typed error with a closed reason set (the caller maps it without string matching).
 */
export class LocalTransferTokenError extends Error {
	/** Why the token was refused. */
	public readonly reason: LocalTransferTokenRejection;

	/**
	 * Names the rejection reason in the message.
	 *
	 * **How to use:** `throw new LocalTransferTokenError("expired")`.
	 * **Where to use:** {@link LocalTransferTokenService}'s verify methods.
	 * **Design:** keeps the cause (a JSON or schema failure) for logs; the message names only the reason.
	 */
	public constructor(reason: LocalTransferTokenRejection, options?: ErrorOptions) {
		super(`Local transfer token rejected: ${reason}`, options);
		this.name = "LocalTransferTokenError";
		this.reason = reason;
	}
}

/**
 * Signs and verifies the capability tokens the local storage driver puts in its upload and download URLs — the local
 * equivalent of an S3 presigned URL.
 *
 * A token binds ONE operation to ONE file id + container + object key and expires. It is an HMAC over the encoded
 * payload with a key generated per process: the local driver is a single-process development backend, and links are
 * short-lived, so a restart simply invalidates outstanding links instead of requiring yet another secret.
 *
 * **How to use:** build ONE per process and share it between the adapter (signs) and the endpoints (verify):
 * `const tokens = new LocalTransferTokenService();`.
 * **Where to use:** development / single-process deployments using {@link LocalObjectStorageAdapter}.
 * **Design:** Encapsulation (the key never leaves the instance), DIP (clock injected), SRP (sign / verify only).
 */
export class LocalTransferTokenService {
	private readonly _signingKey: Buffer = randomBytes(SIGNING_KEY_BYTES);
	private readonly _now: () => number;

	/**
	 * Generates the per-process signing key; `now` defaults to the real clock.
	 *
	 * **How to use:** `new LocalTransferTokenService()` (tests: `new LocalTransferTokenService(() => fixedNow)`).
	 * **Where to use:** the product's storage module, once per process.
	 * **Design:** the clock is a constructor dependency so tests move time without fake timers.
	 */
	public constructor(now: () => number = Date.now) {
		this._now = now;
	}

	/**
	 * Signs a download of one object, valid for `expiresInSeconds`.
	 *
	 * **How to use:** `tokens.signDownload({ fileId, container, path, disposition, fileName }, 300)`.
	 * **Where to use:** the adapter's signed download URL.
	 * **Design:** Template method over the private `sign`.
	 */
	public signDownload(input: Omit<LocalDownloadTokenPayload, "operation" | "expiresAt">, expiresInSeconds: number): string {
		return this.sign({ ...input, operation: "download", expiresAt: this.expiry(expiresInSeconds) });
	}

	/**
	 * Signs an upload of one object, valid for `expiresInSeconds`, bound to its size cap, media type and checksum.
	 *
	 * **How to use:** `tokens.signUpload({ fileId, container, path, maxBytes, mimeType, checksumSha256 }, 300)`.
	 * **Where to use:** the adapter's browser upload ticket.
	 * **Design:** Template method over the private `sign`.
	 */
	public signUpload(input: Omit<LocalUploadTokenPayload, "operation" | "expiresAt">, expiresInSeconds: number): string {
		return this.sign({ ...input, operation: "upload", expiresAt: this.expiry(expiresInSeconds) });
	}

	/**
	 * Verifies a download token and returns what it grants; throws {@link LocalTransferTokenError} otherwise.
	 *
	 * **How to use:** `const grant = tokens.verifyDownload(query.token);` then check `grant.fileId` against the route.
	 * **Where to use:** the product's local download endpoint.
	 * **Design:** Guard (fails closed on any doubt).
	 */
	public verifyDownload(token: string): LocalDownloadTokenPayload {
		const payload = this.verify(token);
		if (payload.operation !== "download") {
			throw new LocalTransferTokenError("WRONG_OPERATION");
		}
		return payload;
	}

	/**
	 * Verifies an upload token and returns what it grants; throws {@link LocalTransferTokenError} otherwise.
	 *
	 * **How to use:** `const ticket = tokens.verifyUpload(form.token);` then check the file id, key and bytes against it.
	 * **Where to use:** the product's local upload endpoint.
	 * **Design:** Guard (fails closed on any doubt).
	 */
	public verifyUpload(token: string): LocalUploadTokenPayload {
		const payload = this.verify(token);
		if (payload.operation !== "upload") {
			throw new LocalTransferTokenError("WRONG_OPERATION");
		}
		return payload;
	}

	/**
	 * The epoch-ms deadline `expiresInSeconds` from now.
	 *
	 * **Design:** Pure over the injected clock.
	 */
	private expiry(expiresInSeconds: number): number {
		return this._now() + expiresInSeconds * MS_PER_SECOND;
	}

	/**
	 * `base64url(json).base64url(hmac)` of a validated payload.
	 *
	 * **Design:** validates before signing, so an invalid payload can never be issued.
	 */
	private sign(payload: LocalTransferTokenPayload): string {
		const encoded = Buffer.from(JSON.stringify(LocalTransferTokenPayloadSchema.parse(payload)), "utf8").toString(TOKEN_ENCODING);
		return `${encoded}${TOKEN_SEPARATOR}${this.mac(encoded).toString(TOKEN_ENCODING)}`;
	}

	/**
	 * Shape → signature (constant time) → payload → expiry, in that order.
	 *
	 * **Design:** checks the signature before parsing anything an attacker wrote.
	 */
	private verify(token: string): LocalTransferTokenPayload {
		const parts = token.split(TOKEN_SEPARATOR);
		const [encoded, signature] = parts;
		if (parts.length !== TOKEN_PART_COUNT || encoded === undefined || signature === undefined || encoded.length === 0) {
			throw new LocalTransferTokenError("MALFORMED");
		}
		const expected = this.mac(encoded);
		const provided = Buffer.from(signature, TOKEN_ENCODING);
		if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
			throw new LocalTransferTokenError("BAD_SIGNATURE");
		}
		const payload = this.decode(encoded);
		if (payload.expiresAt <= this._now()) {
			throw new LocalTransferTokenError("EXPIRED");
		}
		return payload;
	}

	/**
	 * The signed payload, parsed again.
	 *
	 * **Design:** the signature is already verified, so the payload is one `sign` validated with this same schema in
	 * this process: it is still parsed, never trusted blindly — but it cannot fail short of a broken HMAC.
	 */
	private decode(encoded: string): LocalTransferTokenPayload {
		return LocalTransferTokenPayloadSchema.parse(JSON.parse(Buffer.from(encoded, TOKEN_ENCODING).toString("utf8")));
	}

	/**
	 * HMAC-SHA256 of the encoded payload under this instance's key.
	 *
	 * **Design:** the only reader of the private key.
	 */
	private mac(encoded: string): Buffer {
		return createHmac("sha256", this._signingKey).update(encoded).digest();
	}
}
