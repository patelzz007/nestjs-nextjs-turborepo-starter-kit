import { epochMs } from "@kit/core/contracts";
import { describe, expect, it } from "vitest";

import { WebhookDeliveryQueued, WebhookEndpointAutoDisabled, WebhookEventRecorded } from "../outbound/webhook.events";

const AT = epochMs(1_800_000_000_000);

describe("the webhook domain events", () => {
	it("name what happened and carry the ids the after-commit handlers need", () => {
		expect(new WebhookEventRecorded(AT, "ev-1", "t-1")).toMatchObject({ eventName: "webhooks.WebhookEventRecorded", occurredAt: AT, eventId: "ev-1", tenantId: "t-1" });
		expect(new WebhookDeliveryQueued(AT, "dlv-1", "t-1")).toMatchObject({ eventName: "webhooks.WebhookDeliveryQueued", deliveryId: "dlv-1", tenantId: "t-1" });
		expect(new WebhookEndpointAutoDisabled(AT, "ep-1", "t-1", "https://hooks.example.com", 5)).toMatchObject({
			eventName: "webhooks.WebhookEndpointAutoDisabled",
			endpointId: "ep-1",
			url: "https://hooks.example.com",
			consecutiveFailures: 5,
		});
	});
});
