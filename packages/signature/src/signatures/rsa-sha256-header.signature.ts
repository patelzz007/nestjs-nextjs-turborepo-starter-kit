// ============================================
// rsa-sha256-header.signature.ts - An RSA signature of the raw body, base64, in a header (ADR 081)
// ============================================
// CHIP Collect (ADR 020): `X-Signature` is base64 of an RSA PKCS#1 v1.5 signature of the SHA-256 of the raw body,
// verified with the company public key. CHIP Send signs the same way over SHA-512, with each webhook's own key. Only
// the provider can sign — the server holds the public half alone. Neither signs a timestamp; a replay is caught by
// the delivery id.

import { createPublicKey, verify } from "node:crypto";

import { presentHeader, type InboundWebhookRequest } from "../inbound-webhook-request";
import { invalidSignature, missingSignature, VALID_SIGNATURE, type SignatureCheck, type WebhookSignatureVerifier } from "../signature-check";

/** The digests an RSA header signature is computed over. */
export type RsaSignatureDigest = "sha256" | "sha512";

/**
 * Verifies a base64 RSA PKCS#1 v1.5 signature of the raw body in one header, with the provider's public key.
 *
 * **How to use:** `new RsaHeaderVerifier("x-signature", publicKeyPem, "sha512").verify(request)`.
 * **Where to use:** CHIP Send (SHA-512); CHIP Collect uses {@link RsaSha256HeaderVerifier}.
 * **Design:** Strategy behind {@link WebhookSignatureVerifier}; constructor injection of header, key and digest.
 */
export class RsaHeaderVerifier implements WebhookSignatureVerifier {
	/** The header, lower-case. */
	private readonly _header: string;
	/** The provider's public key (PEM). */
	private readonly _publicKeyPem: string;
	/** The digest the provider signs. */
	private readonly _digest: RsaSignatureDigest;

	/**
	 * Keys the verifier for one provider.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** the provider's composition.
	 * **Design:** constructor injection.
	 */
	public constructor(header: string, publicKeyPem: string, digest: RsaSignatureDigest) {
		this._header = header;
		this._publicKeyPem = publicKeyPem;
		this._digest = digest;
	}

	/**
	 * VALID when the signature verifies; a malformed key or signature is INVALID, never a crash.
	 *
	 * **How to use:** `if (verifier.verify(request).verdict !== "VALID") reject()`.
	 * **Where to use:** before reading anything in the body.
	 * **Design:** Strategy method.
	 */
	public verify(request: InboundWebhookRequest): SignatureCheck {
		const presented = presentHeader(request.headers, this._header);
		if (presented === undefined) {
			return missingSignature(`no ${this._header} header`);
		}
		try {
			return verify(this._digest, request.rawBody, createPublicKey(this._publicKeyPem), Buffer.from(presented, "base64"))
				? VALID_SIGNATURE
				: invalidSignature("signature does not match the body");
		} catch {
			// A malformed key or signature cannot verify anything: refused, never a crash on a public route.
			return invalidSignature("signature or public key is malformed");
		}
	}
}

/**
 * The SHA-256 variant (CHIP Collect).
 *
 * **How to use:** `new RsaSha256HeaderVerifier("x-signature", companyPublicKeyPem)`.
 * **Where to use:** CHIP Collect callbacks.
 * **Design:** a specialisation by construction (Liskov: it is an {@link RsaHeaderVerifier}).
 */
export class RsaSha256HeaderVerifier extends RsaHeaderVerifier {
	/**
	 * Fixes the digest to SHA-256.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** the provider's composition.
	 * **Design:** constructor delegation.
	 */
	public constructor(header: string, publicKeyPem: string) {
		super(header, publicKeyPem, "sha256");
	}
}
