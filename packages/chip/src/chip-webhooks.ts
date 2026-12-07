import { derivedDeliveryId, NO_ENVELOPE, parseJsonBody, type GatewayCallback, type GatewayCallbackEnvelope, type GatewayPaymentStatus } from "@kit/payment-gateway";
import { RsaHeaderVerifier, type WebhookSignatureVerifier } from "@kit/signature";
import { z } from "zod";

// CHIP signs every server-to-server message in `X-Signature`: base64 of an RSA PKCS#1 v1.5 signature of the raw body.
// Collect success callbacks are signed SHA-256 with the company public key; Collect webhooks SHA-256 with that
// webhook's own `public_key`; Send webhooks SHA-512 with that webhook's own `public_key`. CHIP signs no timestamp; a
// replay is caught by the delivery id.

/** The header CHIP signs in. */
export const CHIP_SIGNATURE_HEADER = "x-signature";

const ChipPurchaseEnvelopeSchema = z.object({
	id: z.string(),
	status: z.string(),
	/** Unix seconds of the purchase's last change: two callbacks of one status differ by it. */
	updated_on: z.number().int().optional(),
	event_type: z.string().optional(),
});

/**
 * The verifier of Collect success callbacks and Collect webhooks: RSA-SHA256 with the given public key (the company key
 * for success callbacks, the webhook's own key for webhooks).
 *
 * **How to use:** `chipCollectVerifier(publicKeyPem).verify(inboundWebhookRequest(rawBody, headers))`.
 * **Where to use:** the gateway adapter and a product's inbound-webhook route.
 * **Design:** Factory — names the scheme once; DIP — answers `@kit/signature`'s verifier port.
 */
export function chipCollectVerifier(publicKeyPem: string): WebhookSignatureVerifier {
	return new RsaHeaderVerifier(CHIP_SIGNATURE_HEADER, publicKeyPem, "sha256");
}

/**
 * The verifier of CHIP Send webhooks: RSA-SHA512 with the webhook's own `public_key`.
 *
 * **How to use:** `chipSendVerifier(webhook.public_key).verify(request)`.
 * **Where to use:** a product's inbound-webhook route for payouts.
 * **Design:** Factory — names the scheme once; DIP — answers `@kit/signature`'s verifier port.
 */
export function chipSendVerifier(publicKeyPem: string): WebhookSignatureVerifier {
	return new RsaHeaderVerifier(CHIP_SIGNATURE_HEADER, publicKeyPem, "sha512");
}

/**
 * CHIP's purchase status → the package's (the full list is `PurchaseStatus` in the OpenAPI document).
 *
 * **How to use:** `chipStatusOf(purchase.status)`.
 * **Where to use:** mapping a purchase to `GatewayPaymentUpdate`.
 * **Design:** SRP — one mapping; every unknown or pending status stays PENDING (fail safe).
 */
export function chipStatusOf(status: string): GatewayPaymentStatus {
	switch (status) {
		// `pending_refund`: a refund being processed; the money is still the merchant's until it completes.
		case "paid":
		case "cleared":
		case "settled":
		case "pending_refund":
			return "PAID";
		case "error":
		case "blocked":
			return "FAILED";
		case "cancelled":
		case "expired":
		case "released":
			return "CANCELLED";
		case "refunded":
		case "chargeback":
			return "REFUNDED";
		default:
			// created, sent, viewed, overdue, hold, preauthorized and the pending_* states: not paid yet.
			return "PENDING";
	}
}

/**
 * A CHIP callback's identity: `id:status:updated_on` from the signed purchase JSON, named after its event type (or
 * status).
 *
 * **How to use:** `chipCallbackEnvelope(callback)` after the signature checked out.
 * **Where to use:** a product's inbound-webhook de-duplication.
 * **Design:** SRP — derives the identity only; total (a body that is not a purchase has no envelope).
 */
export function chipCallbackEnvelope(callback: GatewayCallback): GatewayCallbackEnvelope {
	const purchase = ChipPurchaseEnvelopeSchema.safeParse(parseJsonBody(callback.rawBody.toString("utf8")));
	if (!purchase.success) {
		return NO_ENVELOPE;
	}
	const { id, status, updated_on: updatedOn, event_type: eventType } = purchase.data;
	return { deliveryId: derivedDeliveryId([id, status], [updatedOn === undefined ? undefined : String(updatedOn)]), eventType: eventType ?? status };
}
