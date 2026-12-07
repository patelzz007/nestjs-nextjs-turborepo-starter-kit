import { createHash } from "node:crypto";

import type { WebhookDeliveryStatus } from "./contracts/outbound";
import type { ReceivedWebhookOutcome, ReceivedWebhookVerification } from "./contracts/received";

// Seed builders (packages plan R10): the product picks what happened; these fill every column the way the running
// code would have, so seeded rows look like real ones and seed coverage sees every column filled.

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
/** When a seeded FAILED delivery is due again (the retry back-off). */
const RETRY_DUE_IN_MS = HOUR_MS;
/** When a seeded PENDING delivery is due (queued a moment ago). */
const QUEUED_DUE_IN_MS = 5 * MINUTE_MS;
/** How long each seeded attempt took. */
const ATTEMPT_DURATION_MS = 180;

/** One received webhook as the product describes it for a seed. */
export interface ReceivedWebhookSeed<TProvider extends string> {
	readonly key: string;
	readonly provider: TProvider;
	readonly providerDeliveryId: string | null;
	readonly eventType: string | null;
	readonly verification: ReceivedWebhookVerification;
	readonly outcome: ReceivedWebhookOutcome;
	readonly httpStatus: number | null;
	readonly minutesAgo: number;
	readonly errorSummary: string | null;
	/** Redeliveries answered without processing. */
	readonly duplicates: number;
}

/** A `ReceivedWebhook` row (without its id), every column filled. */
export interface ReceivedWebhookSeedRow<TProvider extends string> {
	readonly provider: TProvider;
	readonly providerDeliveryId: string | null;
	readonly eventType: string | null;
	readonly verification: ReceivedWebhookVerification;
	readonly outcome: ReceivedWebhookOutcome;
	readonly httpStatus: number | null;
	readonly payloadSha256: string;
	readonly payloadBytes: number;
	readonly headers: Readonly<Record<string, string>>;
	readonly correlationId: string;
	readonly errorSummary: string | null;
	readonly receivedAt: bigint;
	readonly lastReceivedAt: bigint;
	readonly claimedAt: bigint | null;
	readonly completedAt: bigint | null;
	readonly attempts: number;
	readonly duplicateCount: number;
	readonly createdAt: bigint;
	readonly createdBy: string;
	readonly updatedAt: bigint;
	readonly updatedBy: string | null;
}

/**
 * A received webhook as the receiver would have logged it: only a verified delivery was claimed, a settled one was
 * completed a moment later, and every redelivery moved `lastReceivedAt` on by a minute.
 *
 * **How to use:** `prisma.receivedWebhook.create({ data: { id, ...receivedWebhookSeedRow(seed, now) } })`.
 * **Where to use:** the product's seed.
 * **Design:** pure builder (fills every column the way the running code would: realistic, seed-coverage complete).
 */
export function receivedWebhookSeedRow<TProvider extends string>(seed: ReceivedWebhookSeed<TProvider>, now: number): ReceivedWebhookSeedRow<TProvider> {
	const receivedAt = now - seed.minutesAgo * MINUTE_MS;
	const body = JSON.stringify({ seed: seed.key });
	const settled = seed.outcome !== "PROCESSING";
	const claimed = seed.verification === "VALID";
	const actor = `system:webhooks.inbound.${seed.provider.toLowerCase()}`;
	const lastReceivedAt = receivedAt + seed.duplicates * MINUTE_MS;
	return {
		provider: seed.provider,
		providerDeliveryId: seed.providerDeliveryId,
		eventType: seed.eventType,
		verification: seed.verification,
		outcome: seed.outcome,
		httpStatus: seed.httpStatus,
		payloadSha256: createHash("sha256").update(body).digest("hex"),
		payloadBytes: Buffer.byteLength(body),
		headers: { ["content-type"]: "application/json", ["user-agent"]: `${seed.provider.toLowerCase()}-webhooks/1` },
		correlationId: `seed-${seed.key}`,
		errorSummary: seed.errorSummary,
		receivedAt: BigInt(receivedAt),
		lastReceivedAt: BigInt(lastReceivedAt),
		claimedAt: claimed ? BigInt(receivedAt) : null,
		completedAt: claimed && settled ? BigInt(receivedAt + 1) : null,
		attempts: 1 + seed.duplicates,
		duplicateCount: seed.duplicates,
		createdAt: BigInt(receivedAt),
		createdBy: actor,
		updatedAt: BigInt(lastReceivedAt),
		updatedBy: seed.duplicates > 0 || settled ? actor : null,
	};
}

/** One delivery as the product describes it for a seed. */
export interface WebhookDeliverySeed {
	readonly tenantId: string;
	readonly endpointId: string;
	readonly eventId: string;
	readonly eventType: string;
	readonly status: WebhookDeliveryStatus;
	readonly attempts: number;
	readonly lastStatusCode: number | null;
	readonly lastError: string | null;
	/** When its event happened (and the delivery was created), epoch ms. */
	readonly createdAt: number;
}

/** A `WebhookDelivery` row (without its id), every column filled. */
export interface WebhookDeliverySeedRow {
	readonly tenantId: string;
	readonly endpointId: string;
	readonly eventId: string;
	readonly eventType: string;
	readonly status: WebhookDeliveryStatus;
	readonly attempts: number;
	readonly nextAttemptAt: bigint | null;
	readonly lastAttemptAt: bigint | null;
	readonly lastStatusCode: number | null;
	readonly lastError: string | null;
	readonly lastDurationMs: number | null;
	readonly deliveredAt: bigint | null;
	readonly createdAt: bigint;
	readonly createdBy: string;
	readonly updatedAt: bigint;
	readonly updatedBy: string | null;
}

/**
 * When a seeded delivery in `status` is next due, or null when it is settled.
 *
 * **Design:** private pure helper.
 */
function nextAttemptAt(status: WebhookDeliveryStatus, now: number): bigint | null {
	if (status === "FAILED") {
		return BigInt(now + RETRY_DUE_IN_MS);
	}
	return status === "PENDING" ? BigInt(now + QUEUED_DUE_IN_MS) : null;
}

/**
 * A delivery as the pipeline would have left it: an open one is due again later (a FAILED one after the back-off, a
 * PENDING one in a moment), a settled one is not due at all; each attempt took a minute.
 *
 * **How to use:** `prisma.webhookDelivery.create({ data: { id, ...webhookDeliverySeedRow(seed, now) } })`.
 * **Where to use:** the product's seed.
 * **Design:** pure builder (every column filled consistently with the delivery's status).
 */
export function webhookDeliverySeedRow(seed: WebhookDeliverySeed, now: number): WebhookDeliverySeedRow {
	const attempted = seed.attempts > 0;
	return {
		tenantId: seed.tenantId,
		endpointId: seed.endpointId,
		eventId: seed.eventId,
		eventType: seed.eventType,
		status: seed.status,
		attempts: seed.attempts,
		nextAttemptAt: nextAttemptAt(seed.status, now),
		lastAttemptAt: attempted ? BigInt(seed.createdAt + seed.attempts * MINUTE_MS) : null,
		lastStatusCode: seed.lastStatusCode,
		lastError: seed.lastError,
		lastDurationMs: attempted ? ATTEMPT_DURATION_MS : null,
		deliveredAt: seed.status === "SUCCEEDED" ? BigInt(seed.createdAt + MINUTE_MS) : null,
		createdAt: BigInt(seed.createdAt),
		createdBy: "system:webhooks.outbound.sweep",
		updatedAt: BigInt(seed.createdAt + Math.max(1, seed.attempts) * MINUTE_MS),
		updatedBy: attempted ? "system:webhooks.outbound.deliver" : null,
	};
}
