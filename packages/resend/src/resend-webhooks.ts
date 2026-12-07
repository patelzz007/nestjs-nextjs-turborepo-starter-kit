import { StandardWebhooksVerifier, type EpochMsSource, type WebhookSignatureVerifier } from "@kit/signature";

import type { ResendDeliveryStatus, ResendWebhookEvent } from "./contracts";

// Resend signs its webhooks with Standard Webhooks (Svix): `svix-id`, `svix-timestamp` and `svix-signature` over the raw
// body, under the endpoint's `whsec_…` signing secret. Verify first; only a verified body is parsed with
// `ResendWebhookEventSchema`.

/**
 * The verifier of one Resend webhook endpoint.
 *
 * **How to use:** `const check = resendWebhookVerifier(secret, () => Date.now()).verify({ headers, rawBody });`.
 * **Where to use:** the product's webhook controller, before the body is read.
 * **Design:** Factory — names the scheme Resend uses, so a product never picks it by hand; DIP — the clock is injected.
 */
export function resendWebhookVerifier(signingSecret: string, now: EpochMsSource): WebhookSignatureVerifier {
	return new StandardWebhooksVerifier(signingSecret, now);
}

/**
 * The delivery status an event moves an email to, or null for an event that records none (tracking, forwarding,
 * a delay).
 *
 * **How to use:** `const status = resendDeliveryStatusOf(event.type);`.
 * **Where to use:** applying a verified webhook to the product's email log.
 * **Design:** SRP — one mapping; unknown types record nothing (fail safe).
 */
export function resendDeliveryStatusOf(eventType: string): ResendDeliveryStatus | null {
	switch (eventType) {
		case "email.sent":
			return "sent";
		case "email.delivered":
			return "delivered";
		case "email.bounced":
			return "bounced";
		case "email.complained":
			return "complained";
		case "email.failed":
			return "failed";
		default:
			return null;
	}
}

/**
 * A short reason out of a bounce or complaint (`Permanent — 550 5.1.1 user unknown`), at most `maxLength` characters;
 * null for any other event or an empty detail.
 *
 * **How to use:** `resendDeliveryDetailOf(event, 300)`.
 * **Where to use:** storing why an email bounced or was reported.
 * **Design:** SRP — reads the wire and SDK field names alike; the cap is the caller's (its column's) to choose.
 */
export function resendDeliveryDetailOf(event: ResendWebhookEvent, maxLength: number): string | null {
	const detail = event.type === "email.bounced" ? event.data.bounce : event.type === "email.complained" ? event.data.complaint : undefined;
	if (detail === undefined) {
		return null;
	}
	const { bounce_type: bounceType, complaint_type: complaintType, type, message, reason } = detail;
	const parts = [bounceType ?? complaintType ?? type ?? "", message ?? reason ?? ""].filter((part: string): boolean => part.length > 0);
	return parts.length > 0 ? parts.join(" — ").slice(0, maxLength) : null;
}

/**
 * The email log id an event carries in its tags, or null.
 *
 * **How to use:** `resendTagOf(event, RESEND_EMAIL_LOG_ID_TAG)`.
 * **Where to use:** matching a webhook to the product's row (before the send call even returned).
 * **Design:** SRP — one lookup; total.
 */
export function resendTagOf(event: ResendWebhookEvent, tag: string): string | null {
	return event.data.tags?.[tag] ?? null;
}
