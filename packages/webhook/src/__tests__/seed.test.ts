import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { receivedWebhookSeedRow, webhookDeliverySeedRow } from "../seed";

const NOW = 1_800_000_000_000;
const MINUTE = 60_000;

describe("receivedWebhookSeedRow", () => {
	it("logs a verified, settled delivery as claimed and completed, its redeliveries counted", () => {
		const row = receivedWebhookSeedRow(
			{
				key: "gh-push",
				provider: "GITHUB",
				providerDeliveryId: "d-1",
				eventType: "push",
				verification: "VALID",
				outcome: "RECORDED",
				httpStatus: 202,
				minutesAgo: 10,
				errorSummary: null,
				duplicates: 2,
			},
			NOW,
		);

		expect(row).toMatchObject({
			payloadSha256: createHash("sha256").update('{"seed":"gh-push"}').digest("hex"),
			payloadBytes: Buffer.byteLength('{"seed":"gh-push"}'),
			correlationId: "seed-gh-push",
			receivedAt: BigInt(NOW - 10 * MINUTE),
			lastReceivedAt: BigInt(NOW - 8 * MINUTE),
			claimedAt: BigInt(NOW - 10 * MINUTE),
			completedAt: BigInt(NOW - 10 * MINUTE + 1),
			attempts: 3,
			duplicateCount: 2,
			createdBy: "system:webhooks.inbound.github",
			updatedBy: "system:webhooks.inbound.github",
		});
		expect(Object.values(row.headers)).toStrictEqual(["application/json", "github-webhooks/1"]);
	});

	it("never claims a refused request, and leaves one still processing untouched since it arrived", () => {
		const refused = receivedWebhookSeedRow(
			{
				key: "bad",
				provider: "ACME",
				providerDeliveryId: null,
				eventType: null,
				verification: "INVALID",
				outcome: "REJECTED",
				httpStatus: 401,
				minutesAgo: 1,
				errorSummary: "bad",
				duplicates: 0,
			},
			NOW,
		);
		const processing = receivedWebhookSeedRow(
			{
				key: "busy",
				provider: "ACME",
				providerDeliveryId: "d",
				eventType: null,
				verification: "VALID",
				outcome: "PROCESSING",
				httpStatus: null,
				minutesAgo: 1,
				errorSummary: null,
				duplicates: 0,
			},
			NOW,
		);

		expect(refused).toMatchObject({ claimedAt: null, completedAt: null, updatedBy: "system:webhooks.inbound.acme" });
		expect(processing).toMatchObject({ completedAt: null, updatedBy: null });
	});
});

describe("webhookDeliverySeedRow", () => {
	const base = { tenantId: "t", endpointId: "ep", eventId: "ev", eventType: "order.paid", lastStatusCode: null, lastError: null, createdAt: NOW - 60 * MINUTE };

	it("leaves a delivered one settled, with its attempt timed", () => {
		expect(webhookDeliverySeedRow({ ...base, status: "SUCCEEDED", attempts: 1 }, NOW)).toMatchObject({
			nextAttemptAt: null,
			lastAttemptAt: BigInt(base.createdAt + MINUTE),
			lastDurationMs: 180,
			deliveredAt: BigInt(base.createdAt + MINUTE),
			updatedBy: "system:webhooks.outbound.deliver",
		});
	});

	it("makes a failed one due after the back-off and a queued one due in a moment, never delivered", () => {
		expect(webhookDeliverySeedRow({ ...base, status: "FAILED", attempts: 2 }, NOW)).toMatchObject({ nextAttemptAt: BigInt(NOW + 60 * MINUTE), deliveredAt: null });
		expect(webhookDeliverySeedRow({ ...base, status: "PENDING", attempts: 0 }, NOW)).toMatchObject({
			nextAttemptAt: BigInt(NOW + 5 * MINUTE),
			lastAttemptAt: null,
			lastDurationMs: null,
			updatedAt: BigInt(base.createdAt + MINUTE),
			updatedBy: null,
		});
		expect(webhookDeliverySeedRow({ ...base, status: "DEAD", attempts: 10 }, NOW)).toMatchObject({ nextAttemptAt: null });
	});
});
