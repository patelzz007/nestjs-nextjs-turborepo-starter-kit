import { createHmac } from "node:crypto";

import { epochMs } from "@kit/core/contracts";
import { describe, expect, it } from "vitest";

import { deliveryRetryDelayMs, nextDeliveryState, WEBHOOK_DELIVERY_RETRY_POLICY } from "../outbound/delivery-retry.policy";
import { signingTimestamp, WEBHOOK_USER_AGENT, webhookDeliveryHeaders, webhookSignatureHeader } from "../outbound/webhook-signature";

const NOW = epochMs(1_800_000_000_000);
const MINUTE = 60_000;

describe("the delivery retry policy", () => {
	it("doubles from the base delay up to the cap, with jitter either way", () => {
		const policy = WEBHOOK_DELIVERY_RETRY_POLICY;
		const middle = (): number => 0.5;

		expect(deliveryRetryDelayMs(policy, 1, middle)).toBe(30_000);
		expect(deliveryRetryDelayMs(policy, 3, middle)).toBe(2 * MINUTE);
		expect(deliveryRetryDelayMs(policy, 20, middle)).toBe(60 * MINUTE);
		expect(deliveryRetryDelayMs(policy, 0, middle)).toBe(30_000);
		expect(deliveryRetryDelayMs(policy, 1, () => 0)).toBe(24_000);
		expect(deliveryRetryDelayMs({ ...policy, jitterRatio: 2 }, 1, () => 0)).toBe(0);
	});

	it("moves a delivery to SUCCEEDED, FAILED with its next time, or DEAD after the last attempt", () => {
		const policy = WEBHOOK_DELIVERY_RETRY_POLICY;

		expect(nextDeliveryState(0, true, NOW, policy, () => 0.5)).toStrictEqual({ status: "SUCCEEDED", attempts: 1, deliveredAt: NOW, nextAttemptAt: null });
		expect(nextDeliveryState(0, false, NOW, policy, () => 0.5)).toStrictEqual({ status: "FAILED", attempts: 1, deliveredAt: null, nextAttemptAt: NOW + 30_000 });
		expect(nextDeliveryState(policy.maxAttempts - 1, false, NOW, policy, () => 0.5)).toStrictEqual({
			status: "DEAD",
			attempts: policy.maxAttempts,
			deliveredAt: null,
			nextAttemptAt: null,
		});
	});
});

describe("delivery signing", () => {
	it("signs `<timestamp>.<body>` with each secret, the current one first", () => {
		const timestamp = signingTimestamp(NOW);
		const expected = (secret: string): string =>
			`v1=${createHmac("sha256", secret)
				.update(`${String(timestamp)}.{}`)
				.digest("hex")}`;

		expect(timestamp).toBe(1_800_000_000);
		expect(webhookSignatureHeader(["current", "previous"], timestamp, "{}")).toBe(`t=${String(timestamp)},${expected("current")},${expected("previous")}`);
	});

	it("sends the delivery id, the time and the signature, as JSON from the webhook user agent", () => {
		const headers = webhookDeliveryHeaders({ deliveryId: "dlv-1", secrets: ["s"], timestamp: 1, body: "{}" });

		expect(Object.keys(headers)).toStrictEqual(["content-type", "user-agent", "webhook-id", "webhook-timestamp", "webhook-signature"]);
		expect(Object.values(headers).slice(0, 4)).toStrictEqual(["application/json", WEBHOOK_USER_AGENT, "dlv-1", "1"]);
	});
});
