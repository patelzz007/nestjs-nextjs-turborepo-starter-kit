// ============================================
// hmac-sha256-header.signature.ts - HMAC-SHA256 of the raw body, hex, in a header (ADR 081)
// ============================================
// GitHub (`X-Hub-Signature-256: sha256=<hex>`, ADR 052) and the fake payment gateway
// (`x-fake-signature: <hex>`, ADR 020). Checked on the exact bytes received, in constant time,
// before anything in the body is read. Neither provider signs a timestamp: a replay is caught
// by the delivery id instead (ADR 081 §Delivery ids).

import { createHmac } from "node:crypto";

import { presentHeader, type InboundWebhookRequest } from "../inbound-webhook-request";
import { constantTimeEquals, invalidSignature, missingSignature, VALID_SIGNATURE, type SignatureCheck, type WebhookSignatureVerifier } from "../signature-check";

const SHA256_HEX_LENGTH = 64;
const HEX_PATTERN = /^[0-9a-f]+$/u;

/** Where a provider puts its signature. */
export interface HmacSha256HeaderScheme {
	/** The header, lower-case. */
	readonly header: string;
	/** What precedes the hex digest: `sha256=` for GitHub, nothing for the fake gateway. */
	readonly prefix: string;
}

/**
 * The header value a provider would send for `rawBody` under `secret`.
 *
 * **How to use:** `headers[scheme.header] = hmacSha256HeaderSignature(scheme, secret, body)`.
 * **Where to use:** tests and fakes that sign as the provider would.
 * **Design:** pure function (the signing side of {@link HmacSha256HeaderVerifier}).
 */
export function hmacSha256HeaderSignature(scheme: HmacSha256HeaderScheme, secret: string, rawBody: Buffer): string {
	return `${scheme.prefix}${createHmac("sha256", secret).update(rawBody).digest("hex")}`;
}

/**
 * Verifies an HMAC-SHA256 hex digest of the raw body in one header.
 *
 * **How to use:** `new HmacSha256HeaderVerifier({ header: "x-hub-signature-256", prefix: "sha256=" }, secret).verify(request)`.
 * **Where to use:** GitHub webhooks, the fake payment gateway.
 * **Design:** Strategy behind {@link WebhookSignatureVerifier}; constructor injection of scheme and secret.
 */
export class HmacSha256HeaderVerifier implements WebhookSignatureVerifier {
	private readonly _scheme: HmacSha256HeaderScheme;
	private readonly _secret: string;

	/**
	 * Keys the verifier for one provider.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** the provider's composition.
	 * **Design:** constructor injection.
	 */
	public constructor(scheme: HmacSha256HeaderScheme, secret: string) {
		this._scheme = scheme;
		this._secret = secret;
	}

	/**
	 * VALID when the header's digest matches the body under the secret (compared in constant time).
	 *
	 * **How to use:** `if (verifier.verify(request).verdict !== "VALID") reject()`.
	 * **Where to use:** before reading anything in the body.
	 * **Design:** Strategy method.
	 */
	public verify(request: InboundWebhookRequest): SignatureCheck {
		const presented = presentHeader(request.headers, this._scheme.header);
		if (presented === undefined) {
			return missingSignature(`no ${this._scheme.header} header`);
		}
		if (!presented.startsWith(this._scheme.prefix)) {
			return invalidSignature(`${this._scheme.header} does not start with "${this._scheme.prefix}"`);
		}
		const digest = presented.slice(this._scheme.prefix.length).toLowerCase();
		if (digest.length !== SHA256_HEX_LENGTH || !HEX_PATTERN.test(digest)) {
			return invalidSignature(`${this._scheme.header} is not a hex HMAC-SHA256`);
		}
		const expected = createHmac("sha256", this._secret).update(request.rawBody).digest();
		return constantTimeEquals(Buffer.from(digest, "hex"), expected) ? VALID_SIGNATURE : invalidSignature("signature does not match the body");
	}
}
