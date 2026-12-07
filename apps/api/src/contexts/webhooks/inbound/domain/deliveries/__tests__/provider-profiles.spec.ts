import { describe, expect, it } from "vitest";

import type { InboundWebhookRequest } from "@kit/signature";
import { NOTION_WEBHOOK_PROFILE, RESEND_WEBHOOK_PROFILE } from "../provider-profiles";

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

	it("names a Notion event by its id, and nothing for one it cannot read", () => {
		expect(NOTION_WEBHOOK_PROFILE.envelopeOf(request(JSON.stringify({ id: "evt-1", type: "page.created" })))).toEqual({ deliveryId: "evt-1", eventType: "page.created" });
		expect(NOTION_WEBHOOK_PROFILE.envelopeOf(request("{"))).toEqual({ deliveryId: null, eventType: null });
	});
});
