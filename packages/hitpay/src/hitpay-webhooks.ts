import { derivedDeliveryId, NO_ENVELOPE, parseJsonBody, type GatewayCallback, type GatewayCallbackEnvelope, type GatewayPaymentStatus } from "@kit/payment-gateway";
import type { HmacSha256HeaderScheme } from "@kit/signature";
import { z } from "zod";

import { HitpayPaymentRequestSchema, type HitpayPaymentRequest } from "./hitpay-schemas";

// HitPay posts every event to the webhook endpoints registered in its dashboard (or through
// `createWebhookEndpoint`), as JSON signed in `Hitpay-Signature` with the hex HMAC-SHA256 of the raw body under that
// endpoint's salt, and names it with `Hitpay-Event-Object` and `Hitpay-Event-Type`. An endpoint may receive every event:
// payment requests and the charges that pay them are payment news; payouts, orders, invoices, beneficiaries,
// remitters, transfers and recurring billing are verified, recorded and acknowledged, and change no payment. HitPay
// sends no delivery id, so one is derived from the signed body.

/** Where HitPay signs its webhooks: the bare hex HMAC-SHA256 of the raw body. */
export const HITPAY_SIGNATURE_SCHEME: HmacSha256HeaderScheme = { header: "hitpay-signature", prefix: "" };

/** The header naming the object an event is about (`charge`, `payout`, `invoice`, `order`, `transfer`, …). */
export const HITPAY_EVENT_OBJECT_HEADER = "hitpay-event-object";

/** The header naming what happened to it (`created`, `updated`, `completed`, `failed`, …). */
export const HITPAY_EVENT_TYPE_HEADER = "hitpay-event-type";

/** The object a payment request's own events carry (also assumed when the header is absent, as in older deliveries). */
const PAYMENT_REQUEST_OBJECT = "payment_request";

/** The object of a charge event: a payment against a payment request, or not (a POS or invoice charge). */
const CHARGE_OBJECT = "charge";

/** What any HitPay event body has: its own id, its status and when it last changed. */
const HitpayEventBodySchema = z.object({ id: z.string().min(1), status: z.string().optional(), updated_at: z.string().optional() });

/** A charge event's body: the charge, and the payment request it paid (null for a charge with none). */
const HitpayChargeEventSchema = z.object({ id: z.string().min(1), payment_request_id: z.string().min(1).nullable().optional() });

/**
 * What a HitPay webhook is about. An endpoint registered for every event also receives payouts, orders, invoices,
 * beneficiaries, remitters, transfers and recurring billing: only a payment request's own events and a charge that
 * paid a payment request are payment news.
 */
export type HitpayEvent =
	| { readonly kind: "payment_request" }
	| { readonly kind: "charge_of_payment_request"; readonly paymentRequestId: string }
	| { readonly kind: "other"; readonly object: string };

/**
 * A header's value, trimmed and lower-cased, or null when absent or blank.
 *
 * **Design:** SRP — one normalisation for both event headers.
 */
function headerOf(callback: GatewayCallback, name: string): string | null {
	const value = callback.headers[name]?.trim().toLowerCase();
	return value === undefined || value.length === 0 ? null : value;
}

/**
 * HitPay's payment request status → the package's. A completed request whose charge was refunded in full reads as
 * REFUNDED (a partial refund leaves it PAID).
 *
 * **How to use:** `hitpayStatusOf(paymentRequest)`.
 * **Where to use:** mapping a payment request to `GatewayPaymentUpdate`.
 * **Design:** SRP — one mapping; the `default` keeps every unknown or pending status PENDING (fail safe).
 */
export function hitpayStatusOf(request: Pick<HitpayPaymentRequest, "status" | "payments">): GatewayPaymentStatus {
	switch (request.status) {
		case "completed":
			return (request.payments ?? []).some((charge): boolean => charge.status === "refunded") ? "REFUNDED" : "PAID";
		case "failed":
			return "FAILED";
		case "expired":
		case "canceled":
		case "inactive":
			return "CANCELLED";
		default:
			// pending: the payer has not finished checkout yet.
			return "PENDING";
	}
}

/**
 * Classifies a webhook by `Hitpay-Event-Object` (and, for a charge, by the payment request it paid).
 *
 * **How to use:** `switch (hitpayEventOf(callback).kind) { … }` after the signature checked out.
 * **Where to use:** deciding whether a webhook is payment news.
 * **Design:** SRP — classification only; reads only signed data and its headers.
 */
export function hitpayEventOf(callback: GatewayCallback): HitpayEvent {
	const object = headerOf(callback, HITPAY_EVENT_OBJECT_HEADER) ?? PAYMENT_REQUEST_OBJECT;
	if (object === PAYMENT_REQUEST_OBJECT) {
		return { kind: "payment_request" };
	}
	if (object === CHARGE_OBJECT) {
		const charge = HitpayChargeEventSchema.safeParse(parseJsonBody(callback.rawBody.toString("utf8")));
		const paymentRequestId = charge.success ? (charge.data.payment_request_id ?? null) : null;
		return paymentRequestId === null ? { kind: "other", object } : { kind: "charge_of_payment_request", paymentRequestId };
	}
	return { kind: "other", object };
}

/**
 * A HitPay webhook's identity, from the signed body and the event headers. A payment request's event keeps the
 * `id:status:updated_at` it has always had (named after its status); any other event is `object:id:type:updated_at`,
 * named `object.type` (`charge.updated`, `transfer.paid`).
 *
 * **How to use:** `hitpayCallbackEnvelope(callback)` after `verifyCallback`.
 * **Where to use:** a product's inbound-webhook de-duplication.
 * **Design:** SRP — derives the identity only; total (an unreadable body has no delivery id).
 */
export function hitpayCallbackEnvelope(callback: GatewayCallback): GatewayCallbackEnvelope {
	const object = headerOf(callback, HITPAY_EVENT_OBJECT_HEADER);
	if (object === null || object === PAYMENT_REQUEST_OBJECT) {
		const request = HitpayPaymentRequestSchema.safeParse(parseJsonBody(callback.rawBody.toString("utf8")));
		if (!request.success) {
			return NO_ENVELOPE;
		}
		const { id, status, updated_at: updatedAt } = request.data;
		return { deliveryId: derivedDeliveryId([id, status], [updatedAt ?? undefined]), eventType: status };
	}
	const body = HitpayEventBodySchema.safeParse(parseJsonBody(callback.rawBody.toString("utf8")));
	const type = headerOf(callback, HITPAY_EVENT_TYPE_HEADER);
	const eventType = type === null ? object : `${object}.${type}`;
	if (!body.success) {
		return { deliveryId: null, eventType };
	}
	return { deliveryId: derivedDeliveryId([object, body.data.id, type ?? body.data.status ?? object], [body.data.updated_at]), eventType };
}
