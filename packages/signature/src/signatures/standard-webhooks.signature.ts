// ============================================
// standard-webhooks.signature.ts - Standard Webhooks / Svix signatures (ADR 081)
// ============================================
// Resend delivers through Svix (https://www.standardwebhooks.com): `webhook-id`, `webhook-timestamp`
// (Unix seconds) and `webhook-signature` — or the same three under `svix-*` names. The signature is
// `v1,<base64 HMAC-SHA256>` over `<id>.<timestamp>.<raw body>`, keyed by the base64 part of the
// `whsec_…` secret; the header may list several, space-separated (during a key rotation). A timestamp
// more than five minutes from now, either way, is refused — so a captured delivery cannot be replayed
// later, and the reasons are worded exactly as Svix words them (the Resend route's messages match on them).

import { createHmac } from "node:crypto";

import { presentHeader, type InboundWebhookHeaders, type InboundWebhookRequest } from "../inbound-webhook-request";
import {
	constantTimeEquals,
	invalidSignature,
	missingSignature,
	VALID_SIGNATURE,
	type EpochMsSource,
	type SignatureCheck,
	type WebhookSignatureVerifier,
} from "../signature-check";

const MS_PER_SECOND = 1_000;
/** Svix's (and the specification's) tolerance: five minutes either way. */
export const STANDARD_WEBHOOKS_TOLERANCE_SECONDS = 300;
const SECRET_PREFIX = "whsec_";
const SIGNATURE_VERSION = "v1";
const SIGNATURE_LIST_SEPARATOR = " ";
const VERSION_SEPARATOR = ",";
const UNIX_SECONDS_PATTERN = /^\d+$/u;

/** The three signed headers, under the `webhook-*` names or Svix's `svix-*` ones. */
export interface StandardWebhookHeaders {
	readonly id: string | undefined;
	readonly timestamp: string | undefined;
	readonly signature: string | undefined;
}

/**
 * One signed header under its `webhook-*` name, else its `svix-*` name.
 *
 * **Design:** lookup helper (one fallback rule for all three headers).
 */
function standardOrSvix(headers: InboundWebhookHeaders, suffix: string): string | undefined {
	return presentHeader(headers, `webhook-${suffix}`) ?? presentHeader(headers, `svix-${suffix}`);
}

/**
 * The signed headers of a request.
 *
 * **How to use:** `const { id } = standardWebhookHeaders(request.headers)` — the delivery id for de-duplication.
 * **Where to use:** Resend / Svix webhook routes.
 * **Design:** pure function.
 */
export function standardWebhookHeaders(headers: InboundWebhookHeaders): StandardWebhookHeaders {
	return { id: standardOrSvix(headers, "id"), timestamp: standardOrSvix(headers, "timestamp"), signature: standardOrSvix(headers, "signature") };
}

/**
 * The names of the signed headers a request lacks (`webhook-id/svix-id`, …), in order.
 *
 * **How to use:** `missingStandardWebhookHeaders(request.headers).join(", ")` in a refusal.
 * **Where to use:** explaining a MISSING verdict.
 * **Design:** pure function.
 */
export function missingStandardWebhookHeaders(headers: InboundWebhookHeaders): readonly string[] {
	return ["id", "timestamp", "signature"]
		.filter((suffix: string): boolean => standardOrSvix(headers, suffix) === undefined)
		.map((suffix: string): string => `webhook-${suffix}/svix-${suffix}`);
}

/**
 * Verifies Standard Webhooks / Svix signatures, refusing timestamps outside the five-minute tolerance.
 *
 * **How to use:** `new StandardWebhooksVerifier("whsec_…", () => Date.now()).verify(request)`.
 * **Where to use:** Resend (and any Standard Webhooks provider).
 * **Design:** Strategy behind {@link WebhookSignatureVerifier}; the clock is injected (testable tolerance).
 */
export class StandardWebhooksVerifier implements WebhookSignatureVerifier {
	private readonly _key: Buffer;
	private readonly _now: EpochMsSource;

	/**
	 * Decodes the `whsec_` secret and keeps the clock.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** the provider's composition.
	 * **Design:** constructor injection.
	 */
	public constructor(secret: string, now: EpochMsSource) {
		this._key = Buffer.from(secret.startsWith(SECRET_PREFIX) ? secret.slice(SECRET_PREFIX.length) : secret, "base64");
		this._now = now;
	}

	/**
	 * VALID when one of the listed `v1` signatures matches `<id>.<timestamp>.<body>` inside the tolerance.
	 *
	 * **How to use:** `if (verifier.verify(request).verdict !== "VALID") reject()`.
	 * **Where to use:** before reading anything in the body.
	 * **Design:** Strategy method (reasons worded as Svix words them).
	 */
	public verify(request: InboundWebhookRequest): SignatureCheck {
		const { id, timestamp, signature } = standardWebhookHeaders(request.headers);
		if (id === undefined || timestamp === undefined || signature === undefined) {
			return missingSignature(`Missing required headers: ${missingStandardWebhookHeaders(request.headers).join(", ")}`);
		}
		if (!UNIX_SECONDS_PATTERN.test(timestamp)) {
			return invalidSignature("Invalid Signature Headers");
		}
		const signedAt = Number(timestamp);
		const now = Math.floor(this._now() / MS_PER_SECOND);
		if (now - signedAt > STANDARD_WEBHOOKS_TOLERANCE_SECONDS) {
			return invalidSignature("Message timestamp too old");
		}
		if (signedAt - now > STANDARD_WEBHOOKS_TOLERANCE_SECONDS) {
			return invalidSignature("Message timestamp too new");
		}
		const expected = createHmac("sha256", this._key).update(`${id}.${timestamp}.`).update(request.rawBody).digest();
		const matches = signature.split(SIGNATURE_LIST_SEPARATOR).some((entry: string): boolean => {
			const [version, value] = entry.split(VERSION_SEPARATOR);
			return version === SIGNATURE_VERSION && value !== undefined && constantTimeEquals(Buffer.from(value, "base64"), expected);
		});
		return matches ? VALID_SIGNATURE : invalidSignature("No matching signature found");
	}
}
