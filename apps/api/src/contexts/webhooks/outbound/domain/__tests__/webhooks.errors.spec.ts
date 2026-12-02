import { describe, expect, it } from "vitest";

import { WebhookDeliveryNotFoundError, WebhookEndpointChangedError } from "../errors/webhooks.errors";

describe("outbound webhook domain errors", () => {
	it("a missing delivery is not-found and a raced endpoint is a conflict, each with its reason", () => {
		const missing = new WebhookDeliveryNotFoundError("dlv-1");
		const changed = new WebhookEndpointChangedError("ep-1");

		expect([missing.name, missing.code, missing.message]).toStrictEqual(["WebhookDeliveryNotFoundError", "NOT_FOUND", "Webhook delivery not found."]);
		expect(missing.details).toStrictEqual({ deliveryId: "dlv-1", reason: "WEBHOOK_DELIVERY_NOT_FOUND" });
		expect([changed.name, changed.code]).toStrictEqual(["WebhookEndpointChangedError", "CONFLICT"]);
		expect(changed.message).toContain("Reload it and try again");
		expect(changed.details).toStrictEqual({ endpointId: "ep-1", reason: "WEBHOOK_ENDPOINT_CHANGED" });
	});
});
