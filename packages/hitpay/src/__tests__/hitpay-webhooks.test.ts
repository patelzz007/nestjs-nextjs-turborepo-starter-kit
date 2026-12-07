import type { GatewayCallback } from "@kit/payment-gateway";
import { describe, expect, it } from "vitest";

import { HITPAY_EVENT_OBJECT_HEADER, HITPAY_EVENT_TYPE_HEADER, hitpayCallbackEnvelope, hitpayEventOf, hitpayStatusOf } from "../index";

const REQUEST_ID = "9ef68e2e-3569-4f69-9f68-04c7e4bb007c";
const COMPLETED = { id: REQUEST_ID, status: "completed", updated_at: "2026-12-03T16:58:02" };

/** A webhook body with the given event headers (signatures are the gateway's concern, not these functions'). */
function event(body: object, headers: Readonly<Record<string, string>> = {}): GatewayCallback {
	return { rawBody: Buffer.from(JSON.stringify(body)), headers };
}

/** An event named by object and type. */
function named(object: string, type: string, body: object): GatewayCallback {
	return event(body, { [HITPAY_EVENT_OBJECT_HEADER]: object, [HITPAY_EVENT_TYPE_HEADER]: type });
}

describe("hitpayStatusOf", () => {
	it("maps every payment request status, a fully refunded charge to REFUNDED and a partial one to PAID", () => {
		const cases: Record<string, string> = { pending: "PENDING", completed: "PAID", failed: "FAILED", expired: "CANCELLED", canceled: "CANCELLED", inactive: "CANCELLED" };
		expect(Object.keys(cases).map((status) => hitpayStatusOf({ status, payments: [] }))).toStrictEqual(Object.values(cases));
		expect(hitpayStatusOf({ status: "completed", payments: null })).toBe("PAID");
		expect(hitpayStatusOf({ status: "completed", payments: [{ id: "c", status: "refunded" }] })).toBe("REFUNDED");
		expect(hitpayStatusOf({ status: "completed", payments: [{ id: "c", status: "partially_refunded" }] })).toBe("PAID");
	});
});

describe("hitpayEventOf", () => {
	it("treats payment requests and the charges that pay them as payment news, everything else not", () => {
		expect(hitpayEventOf(event(COMPLETED))).toStrictEqual({ kind: "payment_request" });
		expect(hitpayEventOf(named("payment_request", "completed", COMPLETED))).toStrictEqual({ kind: "payment_request" });
		expect(hitpayEventOf(named("charge", "updated", { id: "ch", status: "refunded", payment_request_id: REQUEST_ID }))).toStrictEqual({
			kind: "charge_of_payment_request",
			paymentRequestId: REQUEST_ID,
		});
		expect(hitpayEventOf(named("Charge", "created", { id: "ch", status: "succeeded", payment_request_id: null }))).toStrictEqual({ kind: "other", object: "charge" });
		expect(hitpayEventOf(named("charge", "created", { not: "a charge" }))).toStrictEqual({ kind: "other", object: "charge" });
		expect(
			["payout", "order", "invoice", "beneficiary", "remitter", "transfer", "recurring_billing"].map((object) => hitpayEventOf(named(object, "created", { id: "o" }))),
		).toStrictEqual(["payout", "order", "invoice", "beneficiary", "remitter", "transfer", "recurring_billing"].map((object) => ({ kind: "other", object })));
	});
});

describe("hitpayCallbackEnvelope", () => {
	it("identifies a payment request's event by id, status and update time, named after the status", () => {
		expect(hitpayCallbackEnvelope(event(COMPLETED))).toStrictEqual({ deliveryId: `${REQUEST_ID}:completed:2026-12-03T16:58:02`, eventType: "completed" });
		expect(hitpayCallbackEnvelope(event({ id: REQUEST_ID, status: "completed" }))).toStrictEqual({ deliveryId: `${REQUEST_ID}:completed:`, eventType: "completed" });
		expect(hitpayCallbackEnvelope(event({ hello: "world" }))).toStrictEqual({ deliveryId: null, eventType: null });
		expect(hitpayCallbackEnvelope(event(COMPLETED, { [HITPAY_EVENT_OBJECT_HEADER]: " " })).eventType).toBe("completed");
	});

	it("names any other event object.type, identified by object, id, type and update time", () => {
		const transfer = { id: "transfer-1", status: "paid", updated_at: "2026-12-03T17:00:00" };
		expect(hitpayCallbackEnvelope(named("transfer", "paid", transfer))).toStrictEqual({
			deliveryId: "transfer:transfer-1:paid:2026-12-03T17:00:00",
			eventType: "transfer.paid",
		});
		expect(hitpayCallbackEnvelope(event(transfer, { [HITPAY_EVENT_OBJECT_HEADER]: "transfer" }))).toStrictEqual({
			deliveryId: "transfer:transfer-1:paid:2026-12-03T17:00:00",
			eventType: "transfer",
		});
		expect(hitpayCallbackEnvelope(named("order", "created", { hello: "world" }))).toStrictEqual({ deliveryId: null, eventType: "order.created" });
		expect(hitpayCallbackEnvelope(event({ id: "order-1" }, { [HITPAY_EVENT_OBJECT_HEADER]: "order" }))).toStrictEqual({
			deliveryId: "order:order-1:order:",
			eventType: "order",
		});
	});
});
