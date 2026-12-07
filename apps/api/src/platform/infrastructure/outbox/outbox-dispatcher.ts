// ============================================
// platform/infrastructure/outbox/outbox-dispatcher.ts — the Kafka relay, bound to the platform-event catalogue
// ============================================
// The relay itself is `@kit/outbox`'s; here it is bound to this product's catalogue (which event type belongs on which
// topic), its `kafka` route and its retry numbers.
//
// Design: Inheritance for configuration only (LSP — a drop-in kit dispatcher), Strategy (`prepareOutboxRow`).

import {
	OutboxDispatcher,
	type ClaimedOutboxRow,
	type OutboxClock,
	type OutboxDispatchLimits,
	type OutboxDispatchStore,
	type OutboxLogSink,
	type OutboxPublisher,
	type OutboxRetryPolicy,
	type PreparedOutboxRow,
} from "@kit/outbox";
import {
	KafkaTopicSchema,
	PLATFORM_EVENT_TOPICS,
	PlatformEventEnvelopeSchema,
	PlatformEventMessageSchema,
	QUEUE_JOB_OPTIONS,
	type KafkaTopic,
	type PlatformEventMessage,
} from "@workspace/shared";

import type { ApiOutboxRoute } from "./outbox-routes";

/** The product's broker boundary: a platform event on its catalogue topic. */
export type PlatformOutboxPublisher = OutboxPublisher<KafkaTopic, PlatformEventMessage>;

const FIVE_MINUTES_MS = 5 * 60_000;
const TWO_MINUTES_MS = 2 * 60_000;
const OUTBOX_BATCH_SIZE = 50;
const OUTBOX_JITTER_RATIO = 0.2;

/**
 * Per-row retry policy — attempts and base delay reuse the `outboxPublish` BullMQ preset so queue retries and row
 * retries share one set of numbers.
 */
export const OUTBOX_RETRY_POLICY: OutboxRetryPolicy = {
	maxAttempts: QUEUE_JOB_OPTIONS.outboxPublish.attempts,
	baseDelayMs: QUEUE_JOB_OPTIONS.outboxPublish.backoff.delay,
	maxDelayMs: FIVE_MINUTES_MS,
	jitterRatio: OUTBOX_JITTER_RATIO,
};

/** Batch size, claim lease and stale-backlog line of both relays. */
export const OUTBOX_DISPATCH_LIMITS: OutboxDispatchLimits = {
	batchSize: OUTBOX_BATCH_SIZE,
	claimLeaseMs: TWO_MINUTES_MS,
	staleBacklogAgeMs: FIVE_MINUTES_MS,
};

/**
 * Re-validates a stored row into the wire message: a catalogue topic, a platform-event envelope whose type belongs
 * on that topic. The stable `eventId` is the row id, so a republish after a crash is recognisable downstream.
 *
 * **How to use:** passed as the dispatcher's `prepare`.
 * **Where to use:** {@link PlatformEventDispatcher} (and tests of the catalogue rules).
 * **Design:** Strategy — every rule that can never pass on retry yields `malformed` (dead-lettered at once).
 */
export function prepareOutboxRow(row: ClaimedOutboxRow): PreparedOutboxRow<KafkaTopic, PlatformEventMessage> {
	const topic = KafkaTopicSchema.safeParse(row.topic);
	if (!topic.success) {
		return { kind: "malformed", error: `unknown topic "${row.topic}"` };
	}
	const envelope = PlatformEventEnvelopeSchema.safeParse(row.payload);
	if (!envelope.success) {
		return { kind: "malformed", error: `invalid envelope: ${envelope.error.message}` };
	}
	if (PLATFORM_EVENT_TOPICS[envelope.data.type] !== topic.data) {
		return { kind: "malformed", error: `event type ${envelope.data.type} does not belong on topic ${topic.data}` };
	}
	const message = PlatformEventMessageSchema.safeParse({ ...envelope.data, eventId: row.id });
	if (!message.success) {
		return { kind: "malformed", error: `invalid wire message: ${message.error.message}` };
	}
	return { kind: "ready", topic: topic.data, message: message.data };
}

/**
 * The platform-event outbox relay: `@kit/outbox`'s dispatcher on the `kafka` route with this product's catalogue.
 *
 * **How to use:** `new PlatformEventDispatcher(store, publisher, clock, logger)` (policy, limits and jitter default to
 * the API's numbers; tests pass their own).
 * **Where to use:** the outbox publish processor.
 * **Design:** see the file header.
 */
export class PlatformEventDispatcher extends OutboxDispatcher<KafkaTopic, PlatformEventMessage, ApiOutboxRoute> {
	/**
	 * **How to use:** see the class example.
	 * **Where to use:** the outbox publish processor.
	 * **Design:** fixes the route and `prepare`; everything else is injected.
	 */
	public constructor(
		store: OutboxDispatchStore<ApiOutboxRoute>,
		publisher: PlatformOutboxPublisher,
		clock: OutboxClock,
		logger: OutboxLogSink,
		policy: OutboxRetryPolicy = OUTBOX_RETRY_POLICY,
		limits: OutboxDispatchLimits = OUTBOX_DISPATCH_LIMITS,
		random: () => number = Math.random,
	) {
		super({ store, route: "kafka", publisher, clock, logger, prepare: prepareOutboxRow, policy, limits, random });
	}
}
