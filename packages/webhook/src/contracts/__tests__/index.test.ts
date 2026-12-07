import { describe, expect, it } from "vitest";

import {
	ReceivedWebhookFieldsSchema,
	RotateWebhookSecretSchema,
	WEBHOOK_SECRET_PATTERN,
	WebhookDeliveryFieldsSchema,
	WebhookEndpointDescriptionSchema,
	WebhookEndpointFieldsSchema,
	WebhookEndpointUrlSchema,
} from "../index";

const ID = "019b76da-a810-7000-8000-000000000001";
const AT = 1_800_000_000_000;

describe("the outbound webhook contracts", () => {
	it("take an http(s) address and a trimmed description", () => {
		expect(WebhookEndpointUrlSchema.safeParse("https://hooks.example.com/in").success).toBe(true);
		expect(WebhookEndpointUrlSchema.safeParse("ftp://hooks.example.com").success).toBe(false);
		expect(WebhookEndpointDescriptionSchema.parse("  Orders  ")).toBe("Orders");
	});

	it("keep the previous secret 24 hours by default, at most 72", () => {
		expect(RotateWebhookSecretSchema.parse({})).toStrictEqual({ keepPreviousForHours: 24 });
		expect(RotateWebhookSecretSchema.safeParse({ keepPreviousForHours: 73 }).success).toBe(false);
		expect(WEBHOOK_SECRET_PATTERN.test("whsec_abc")).toBe(true);
	});

	it("describe an endpoint and a delivery before the catalogue narrows their types", () => {
		const endpoint = {
			id: ID,
			url: "https://hooks.example.com/in",
			description: "",
			eventTypes: ["order.paid"],
			status: "ACTIVE",
			disabledReason: null,
			disabledAt: null,
			secretHint: "ab12",
			previousSecretExpiresAt: null,
			consecutiveFailures: 0,
			lastDeliveryAt: null,
			version: 0,
		};
		expect(WebhookEndpointFieldsSchema.parse(endpoint)).toStrictEqual(endpoint);
		const delivery = {
			id: ID,
			endpointId: ID,
			endpointUrl: "https://hooks.example.com/in",
			eventId: ID,
			eventType: "order.paid",
			status: "DEAD",
			attempts: 10,
			nextAttemptAt: null,
			lastAttemptAt: AT,
			lastStatusCode: null,
			lastError: "timeout",
			lastDurationMs: 10_000,
			deliveredAt: null,
			createdAt: AT,
		};
		expect(WebhookDeliveryFieldsSchema.parse(delivery)).toStrictEqual(delivery);
	});
});

describe("the received webhook contracts", () => {
	it("describe a received row with any provider name", () => {
		const row = {
			id: ID,
			provider: "ACME",
			providerDeliveryId: null,
			eventType: null,
			verification: "MISSING",
			outcome: "REJECTED",
			httpStatus: 401,
			attempts: 1,
			duplicateCount: 0,
			receivedAt: AT,
			lastReceivedAt: AT,
			completedAt: AT,
			correlationId: null,
		};
		expect(ReceivedWebhookFieldsSchema.parse(row)).toStrictEqual(row);
	});
});
