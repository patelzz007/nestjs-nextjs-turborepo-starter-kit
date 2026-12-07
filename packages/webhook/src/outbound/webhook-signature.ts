import { createHmac } from "node:crypto";

import { WEBHOOK_ID_HEADER, WEBHOOK_SIGNATURE_HEADER, WEBHOOK_TIMESTAMP_HEADER } from "../contracts/outbound";

/**
 * How a delivery is signed (a timestamped HMAC like Stripe's): the receiver recomputes
 * `HMAC-SHA256(secret, "<timestamp>.<raw body>")` and compares it with each `v1=` of `Webhook-Signature`. During a
 * secret rotation's grace both secrets sign, so a receiver that still holds the previous one keeps accepting.
 */

const MS_PER_SECOND = 1000;
const CONTENT_TYPE_HEADER = "content-type";
const USER_AGENT_HEADER = "user-agent";
/** Who the deliveries say they come from. */
export const WEBHOOK_USER_AGENT = "Webhooks/1";

/**
 * The unix-seconds signing time of `nowMs`.
 *
 * **How to use:** `webhookDeliveryHeaders({ …, timestamp: signingTimestamp(now) })`.
 * **Where to use:** before signing a delivery.
 * **Design:** pure conversion.
 */
export function signingTimestamp(nowMs: number): number {
	return Math.floor(nowMs / MS_PER_SECOND);
}

/**
 * `v1=<hex>` for one secret.
 *
 * **Design:** private HMAC step.
 */
function signatureWith(secret: string, timestamp: number, body: string): string {
	return `v1=${createHmac("sha256", secret)
		.update(`${String(timestamp)}.${body}`)
		.digest("hex")}`;
}

/**
 * `t=<timestamp>,v1=<hex>[,v1=<hex>]`: one `v1=` per signing secret, the current one first.
 *
 * **How to use:** `webhookSignatureHeader([current, previous], timestamp, body)`.
 * **Where to use:** signing a delivery; receiver-side tests that recompute it.
 * **Design:** pure function (Stripe-style timestamped HMAC; rotation-friendly by listing every secret).
 */
export function webhookSignatureHeader(secrets: readonly string[], timestamp: number, body: string): string {
	return [`t=${String(timestamp)}`, ...secrets.map((secret: string): string => signatureWith(secret, timestamp, body))].join(",");
}

/**
 * Every header a delivery is sent with.
 *
 * **How to use:** `sender.send({ url, body, headers: webhookDeliveryHeaders({ deliveryId, secrets, timestamp, body }) })`.
 * **Where to use:** the delivery engine's prepare step.
 * **Design:** pure builder (one place defines the wire headers).
 */
export function webhookDeliveryHeaders(input: {
	readonly deliveryId: string;
	readonly secrets: readonly string[];
	readonly timestamp: number;
	readonly body: string;
}): Readonly<Record<string, string>> {
	return {
		[CONTENT_TYPE_HEADER]: "application/json",
		[USER_AGENT_HEADER]: WEBHOOK_USER_AGENT,
		[WEBHOOK_ID_HEADER.toLowerCase()]: input.deliveryId,
		[WEBHOOK_TIMESTAMP_HEADER.toLowerCase()]: String(input.timestamp),
		[WEBHOOK_SIGNATURE_HEADER.toLowerCase()]: webhookSignatureHeader(input.secrets, input.timestamp, input.body),
	};
}
