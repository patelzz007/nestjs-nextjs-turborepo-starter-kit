import { inboundWebhookRequest } from "@kit/signature";
import { RECEIVED_WEBHOOK_DELIVERY_ID_MAX_LENGTH, RECEIVED_WEBHOOK_EVENT_TYPE_MAX_LENGTH } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { PAYMENT_CALLBACK_PROFILES } from "../services/payment-callback-profiles";

function request(body: string): ReturnType<typeof inboundWebhookRequest> {
	return inboundWebhookRequest(Buffer.from(body, "utf8"), {});
}

describe("the payment gateways' callback profiles (ADR 081 §Delivery ids)", () => {
	it("record each gateway under its received-webhooks provider", () => {
		expect(Object.fromEntries(Object.entries(PAYMENT_CALLBACK_PROFILES).map(([name, profile]) => [name, profile.provider]))).toStrictEqual({
			BILLPLZ: "BILLPLZ",
			CHIP: "CHIP",
			HITPAY: "HITPAY",
			FAKE: "FAKE_PAYMENTS",
		});
	});

	it("derive a Billplz delivery from the bill, its state and whether it is paid, the payment time optional", () => {
		expect(PAYMENT_CALLBACK_PROFILES.BILLPLZ.envelopeOf(request("id=bill_1&state=paid&paid=true&paid_at=2026-12-01"))).toStrictEqual({
			deliveryId: "bill_1:paid:true:2026-12-01",
			eventType: "paid",
		});
		expect(PAYMENT_CALLBACK_PROFILES.BILLPLZ.envelopeOf(request("id=bill_1&state=due&paid=false"))).toStrictEqual({ deliveryId: "bill_1:due:false:", eventType: "due" });
	});

	it("name a CHIP purchase by id, status and update time, its event type first", () => {
		expect(
			PAYMENT_CALLBACK_PROFILES.CHIP.envelopeOf(request(JSON.stringify({ id: "p-1", status: "paid", updated_on: 1_790_000_000, event_type: "purchase.paid" }))),
		).toStrictEqual({
			deliveryId: "p-1:paid:1790000000",
			eventType: "purchase.paid",
		});
		expect(PAYMENT_CALLBACK_PROFILES.CHIP.envelopeOf(request(JSON.stringify({ id: "p-1", status: "paid" }))).eventType).toBe("paid");
		expect(PAYMENT_CALLBACK_PROFILES.CHIP.envelopeOf(request("{}"))).toStrictEqual({ deliveryId: null, eventType: null });
	});

	it("name a HitPay payment request by id, status and update time", () => {
		expect(PAYMENT_CALLBACK_PROFILES.HITPAY.envelopeOf(request(JSON.stringify({ id: "pr-1", status: "completed", updated_at: "2026-12-03T16:58:02" })))).toStrictEqual({
			deliveryId: "pr-1:completed:2026-12-03T16:58:02",
			eventType: "completed",
		});
	});

	it("name a fake gateway callback by id and status, and nothing for one it cannot read", () => {
		expect(PAYMENT_CALLBACK_PROFILES.FAKE.envelopeOf(request(JSON.stringify({ id: "f-1", status: "succeeded" })))).toStrictEqual({
			deliveryId: "f-1:succeeded",
			eventType: "succeeded",
		});
		expect(PAYMENT_CALLBACK_PROFILES.FAKE.envelopeOf(request("[]"))).toStrictEqual({ deliveryId: null, eventType: null });
	});

	it("keep the inbound path's limits: an id or event name too long to store reads as none", () => {
		const id = "x".repeat(RECEIVED_WEBHOOK_DELIVERY_ID_MAX_LENGTH);
		const status = "y".repeat(RECEIVED_WEBHOOK_EVENT_TYPE_MAX_LENGTH + 1);
		expect(PAYMENT_CALLBACK_PROFILES.FAKE.envelopeOf(request(JSON.stringify({ id, status })))).toStrictEqual({ deliveryId: null, eventType: null });
	});
});
