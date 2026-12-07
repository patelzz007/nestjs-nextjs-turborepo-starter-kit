import { describe, expect, it } from "vitest";

import {
	WebhookDeliveryInProgressError,
	WebhookDeliveryNotFoundError,
	WebhookEndpointChangedError,
	WebhookEndpointLimitReachedError,
	WebhookEndpointNotActiveError,
	WebhookEndpointNotFoundError,
	WebhookEndpointUrlRefusedError,
	WebhooksNotConfiguredError,
} from "../outbound/webhooks.errors";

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

	it("name every other refusal with its code and reason", () => {
		expect(new WebhookEndpointNotFoundError("ep-1")).toMatchObject({ code: "NOT_FOUND", details: { endpointId: "ep-1", reason: "WEBHOOK_ENDPOINT_NOT_FOUND" } });
		expect(new WebhookEndpointLimitReachedError(10)).toMatchObject({
			code: "CONFLICT",
			message: "A business can have at most 10 webhook endpoints. Remove one first.",
			details: { limit: 10, reason: "WEBHOOK_ENDPOINT_LIMIT_REACHED" },
		});
		expect(new WebhookEndpointUrlRefusedError("Use HTTPS.", "NOT_HTTPS")).toMatchObject({
			code: "VALIDATION_ERROR",
			message: "Use HTTPS.",
			details: { field: "url", reason: "WEBHOOK_ENDPOINT_URL_REFUSED", refusal: "NOT_HTTPS" },
		});
		expect(new WebhookEndpointNotActiveError("ep-1")).toMatchObject({ code: "CONFLICT", details: { reason: "WEBHOOK_ENDPOINT_NOT_ACTIVE" } });
		expect(new WebhookDeliveryInProgressError("dlv-1")).toMatchObject({ code: "CONFLICT", details: { reason: "WEBHOOK_DELIVERY_IN_PROGRESS" } });
		expect(new WebhooksNotConfiguredError()).toMatchObject({ code: "WEBHOOKS_NOT_CONFIGURED", details: {} });
	});
});
