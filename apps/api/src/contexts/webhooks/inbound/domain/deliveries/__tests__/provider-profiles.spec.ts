import { describe, expect, it } from "vitest";

import type { InboundWebhookRequest } from "../../inbound-webhook-request";
import { CHIP_CALLBACK_PROFILE, FAKE_PAYMENT_CALLBACK_PROFILE, NOTION_WEBHOOK_PROFILE, RESEND_WEBHOOK_PROFILE } from "../provider-profiles";

function request(body: string, headers: InboundWebhookRequest["headers"] = {}): InboundWebhookRequest {
	return { rawBody: Buffer.from(body, "utf8"), headers };
}

describe("inbound provider profiles", () => {
	it("reads Resend's delivery from its signed id header, and no event type from a body it cannot read", () => {
		expect(RESEND_WEBHOOK_PROFILE.envelopeOf(request(JSON.stringify({ type: "email.delivered" }), { "webhook-id": "msg_1" }))).toEqual({
			deliveryId: "msg_1",
			eventType: "email.delivered",
		});
		expect(RESEND_WEBHOOK_PROFILE.envelopeOf(request("not json", { "webhook-id": "msg_1" }))).toEqual({ deliveryId: "msg_1", eventType: null });
	});

	it("names a CHIP purchase by id, status and update time, its event type first", () => {
		const updated = CHIP_CALLBACK_PROFILE.envelopeOf(request(JSON.stringify({ id: "p-1", status: "paid", updated_on: 1_790_000_000, event_type: "purchase.paid" })));
		expect(updated.deliveryId).toContain("p-1");
		expect(updated.deliveryId).toContain("1790000000");
		expect(updated.eventType).toBe("purchase.paid");

		const plain = CHIP_CALLBACK_PROFILE.envelopeOf(request(JSON.stringify({ id: "p-1", status: "paid" })));
		expect(plain.eventType).toBe("paid");
		expect(CHIP_CALLBACK_PROFILE.envelopeOf(request("{}"))).toEqual({ deliveryId: null, eventType: null });
	});

	it("names a fake gateway callback by id and status, and nothing for one it cannot read", () => {
		expect(FAKE_PAYMENT_CALLBACK_PROFILE.envelopeOf(request(JSON.stringify({ id: "f-1", status: "succeeded" }))).eventType).toBe("succeeded");
		expect(FAKE_PAYMENT_CALLBACK_PROFILE.envelopeOf(request("[]"))).toEqual({ deliveryId: null, eventType: null });
	});

	it("names a Notion event by its id, and nothing for one it cannot read", () => {
		expect(NOTION_WEBHOOK_PROFILE.envelopeOf(request(JSON.stringify({ id: "evt-1", type: "page.created" })))).toEqual({ deliveryId: "evt-1", eventType: "page.created" });
		expect(NOTION_WEBHOOK_PROFILE.envelopeOf(request("{"))).toEqual({ deliveryId: null, eventType: null });
	});
});
