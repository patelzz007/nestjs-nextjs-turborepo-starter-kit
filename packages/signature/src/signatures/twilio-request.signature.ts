// ============================================
// twilio-request.signature.ts - Twilio's request signature (ADR 070, ADR 081)
// ============================================
// Twilio signs `<full URL><key1><value1><key2><value2>…` (the POST form fields sorted by key) with
// HMAC-SHA1 of the account's auth token, base64, in `X-Twilio-Signature`. The URL is part of what is signed,
// so the verifier is keyed with the exact public URL Twilio posted to. Twilio signs no timestamp; a replay is
// caught by the delivery id.

import { createHmac } from "node:crypto";

import { formFields } from "../form-fields";
import { presentHeader, type InboundWebhookRequest } from "../inbound-webhook-request";
import { constantTimeEquals, invalidSignature, missingSignature, VALID_SIGNATURE, type SignatureCheck, type WebhookSignatureVerifier } from "../signature-check";

export const TWILIO_SIGNATURE_HEADER = "x-twilio-signature";

/**
 * The signature Twilio sends for a POST of `params` to `url`.
 *
 * **How to use:** `headers[TWILIO_SIGNATURE_HEADER] = twilioSignature(token, url, fields)`.
 * **Where to use:** tests and fakes that sign as Twilio would.
 * **Design:** pure function (the signing side of {@link TwilioSignatureVerifier}).
 */
export function twilioSignature(authToken: string, url: string, params: Readonly<Record<string, string>>): string {
	const data = Object.keys(params)
		.sort()
		// Each key comes from `params` itself, so it always has a value (`String` only narrows the type).
		.reduce((joined: string, key: string): string => `${joined}${key}${String(params[key])}`, url);
	return createHmac("sha1", authToken).update(data).digest("base64");
}

/**
 * Verifies `X-Twilio-Signature` over the public URL and the sorted form fields.
 *
 * **How to use:** `new TwilioSignatureVerifier(authToken, "https://api.example.com/webhooks/twilio").verify(request)`.
 * **Where to use:** Twilio status callbacks.
 * **Design:** Strategy behind {@link WebhookSignatureVerifier}; constructor injection of token and URL.
 */
export class TwilioSignatureVerifier implements WebhookSignatureVerifier {
	private readonly _authToken: string;
	/** The full public URL Twilio posted to. */
	private readonly _url: string;

	/**
	 * Keys the verifier with the account token and the exact public URL.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** the provider's composition.
	 * **Design:** constructor injection.
	 */
	public constructor(authToken: string, url: string) {
		this._authToken = authToken;
		this._url = url;
	}

	/**
	 * VALID when the header matches the signature of the URL and the body's form fields.
	 *
	 * **How to use:** `if (verifier.verify(request).verdict !== "VALID") reject()`.
	 * **Where to use:** before reading anything in the body.
	 * **Design:** Strategy method.
	 */
	public verify(request: InboundWebhookRequest): SignatureCheck {
		const presented = presentHeader(request.headers, TWILIO_SIGNATURE_HEADER);
		if (presented === undefined) {
			return missingSignature(`no ${TWILIO_SIGNATURE_HEADER} header`);
		}
		const expected = twilioSignature(this._authToken, this._url, Object.fromEntries(formFields(request.rawBody)));
		return constantTimeEquals(Buffer.from(presented), Buffer.from(expected)) ? VALID_SIGNATURE : invalidSignature("signature does not match the URL and fields");
	}
}
