import type { InboxDeadLetterReason } from "@prisma/client";
import { DAY_MS } from "@workspace/shared";

import { prisma } from "./client";
import { uuid } from "./seed-uuid";
import { sha256BytesHex } from "./helpers";

/**
 * Development-scenario sample of parked Kafka records (`InboxDeadLetter`),
 * so the operator runbook queries (docs/technical/messaging.md) have
 * something to show. Shaped exactly as apps/analytics-consumer parks them:
 * raw bytes + ORIGINAL size + SHA-256 + truncation flag, the attempts made,
 * and the `analytics-warehouse` consumer id its RLS policies are scoped to.
 */

/** ANALYTICS_CONSUMER_ID in packages/analytics-inbox/src/message-handler.ts. */
export const DEAD_LETTER_SEED_CONSUMER = "analytics-warehouse";

const SEED_TOPIC = "platform.rewards";

export interface DeadLetterSeedRow {
	readonly id: string;
	readonly consumer: string;
	readonly topic: string;
	readonly partition: number;
	readonly offset: string;
	readonly eventId: string | null;
	readonly reason: InboxDeadLetterReason;
	readonly error: string;
	readonly attempts: number;
	readonly rawValue: Uint8Array<ArrayBuffer>;
	readonly rawValueSizeBytes: number;
	readonly rawValueSha256: string;
	readonly rawValueTruncated: boolean;
	readonly receivedAt: bigint;
}

interface DeadLetterSeedSpec {
	readonly key: string;
	readonly offset: string;
	readonly eventId: string | null;
	readonly reason: DeadLetterSeedRow["reason"];
	readonly error: string;
	readonly attempts: number;
	readonly value: string;
	readonly daysAgo: number;
}

const RETRIED_EVENT_ID = uuid.uuidFor("dead-letter-seed-event", "retries-exhausted");
const PERMANENT_FAILURE_EVENT_ID = uuid.uuidFor("dead-letter-seed-event", "permanent-processing-error");

const SPECS: readonly DeadLetterSeedSpec[] = [
	{
		key: "malformed-json",
		offset: "9000000001",
		eventId: null,
		reason: "MALFORMED_JSON",
		error: "Unexpected token 'n', \"{not json\" is not valid JSON",
		attempts: 1,
		value: "{not json",
		daysAgo: 2,
	},
	{
		key: "retries-exhausted",
		offset: "9000000002",
		eventId: RETRIED_EVENT_ID,
		reason: "RETRIES_EXHAUSTED",
		error: "after 5 attempts: Connection terminated due to connection timeout",
		attempts: 5,
		value: JSON.stringify({
			eventId: RETRIED_EVENT_ID,
			type: "reward.platform",
			correlationId: "seed-dead-letter",
			occurredAt: 1_790_812_800_000,
			payload: { event: "reward.auto_published", actorUserId: null, tenantId: null, metadata: {} },
		}),
		daysAgo: 1,
	},
	// A tombstone (null value) on the topic: nothing to parse.
	{ key: "empty-message", offset: "9000000003", eventId: null, reason: "EMPTY_MESSAGE", error: "Message has no value", attempts: 1, value: "", daysAgo: 3 },
	// JSON, but not an event envelope (no eventId / type).
	{
		key: "schema-violation",
		offset: "9000000004",
		eventId: null,
		reason: "SCHEMA_VIOLATION",
		error: 'Invalid envelope: "eventId" is required; "type" is required',
		attempts: 1,
		value: JSON.stringify({ hello: "world" }),
		daysAgo: 4,
	},
	// A valid event the projection can never apply: retrying cannot help, so it is parked at once.
	{
		key: "permanent-processing-error",
		offset: "9000000005",
		eventId: PERMANENT_FAILURE_EVENT_ID,
		reason: "PERMANENT_PROCESSING_ERROR",
		error: 'insert or update on table "AnalyticsEvent" violates check constraint "AnalyticsEvent_occurredAt_check"',
		attempts: 1,
		value: JSON.stringify({
			eventId: PERMANENT_FAILURE_EVENT_ID,
			type: "reward.platform",
			correlationId: "seed-dead-letter-permanent",
			occurredAt: -1,
			payload: { event: "reward.auto_published", actorUserId: null, tenantId: null, metadata: {} },
		}),
		daysAgo: 5,
	},
];

/** Pure, deterministic rows (except `receivedAt`, relative to `nowMs` so retention keeps them). */
export function buildDeadLetterSeedRows(nowMs: number): readonly DeadLetterSeedRow[] {
	return SPECS.map((spec: DeadLetterSeedSpec): DeadLetterSeedRow => {
		const bytes = Buffer.from(spec.value, "utf8");
		return {
			id: uuid.uuidFor("inbox-dead-letter", spec.key),
			consumer: DEAD_LETTER_SEED_CONSUMER,
			topic: SEED_TOPIC,
			partition: 0,
			offset: spec.offset,
			eventId: spec.eventId,
			reason: spec.reason,
			error: spec.error,
			attempts: spec.attempts,
			rawValue: new Uint8Array(bytes),
			rawValueSizeBytes: bytes.length,
			rawValueSha256: sha256BytesHex(bytes),
			rawValueTruncated: false,
			receivedAt: BigInt(nowMs - spec.daysAgo * DAY_MS),
		};
	});
}

/** Idempotent upsert of the sample dead letters; returns how many the consumer id now has. */
export async function seedInboxDeadLetters(nowMs: number = Date.now()): Promise<number> {
	for (const row of buildDeadLetterSeedRows(nowMs)) {
		const data = {
			consumer: row.consumer,
			topic: row.topic,
			partition: row.partition,
			offset: row.offset,
			eventId: row.eventId,
			reason: row.reason,
			error: row.error,
			attempts: row.attempts,
			rawValue: row.rawValue,
			rawValueSizeBytes: row.rawValueSizeBytes,
			rawValueSha256: row.rawValueSha256,
			rawValueTruncated: row.rawValueTruncated,
			receivedAt: row.receivedAt,
		};
		// Upsert by the natural key (Kafka coordinates per consumer) — the same row a real park would hit.
		await prisma.inboxDeadLetter.upsert({
			where: { consumer_topic_partition_offset: { consumer: row.consumer, topic: row.topic, partition: row.partition, offset: row.offset } },
			create: { id: row.id, ...data },
			update: data,
		});
	}
	return prisma.inboxDeadLetter.count({ where: { consumer: DEAD_LETTER_SEED_CONSUMER } });
}
