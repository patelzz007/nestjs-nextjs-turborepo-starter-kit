// ============================================
// outbox-dispatcher.ts — the outbox's relay to a broker
// ============================================
// At least once, in order, with per-row retries and dead-lettering. Generic over the product's topics, messages and
// routes: the product says how a stored row becomes a wire message (`prepare`) and how a message is published.
//
// Design: Template method as a class (claim → deliver each → mark; the steps that vary are injected — Strategy for
// `prepare` and the publisher, DIP for store / clock / logger), settling delegated to `OutboxRowSettler` (SRP).

import { CaughtValueSchema, caughtValueMessage } from "@kit/core/contracts";

import type { ClaimedOutboxRow, OutboxClock, OutboxDispatchLimits, OutboxDispatchStore, OutboxLogSink, OutboxRetryPolicy } from "./outbox-ports";
import { OutboxRowSettler } from "./outbox-row-settler";

/**
 * The publisher cannot reach its broker right now (e.g. Kafka not connected yet) and did NOT attempt the send. Not a
 * failure of the row: the dispatcher releases the batch without spending an attempt, so an outage of any length never
 * dead-letters an event.
 *
 * **How to use:** `throw new OutboxPublisherUnavailableError("kafka not connected")` from a publisher.
 * **Where to use:** a publisher's "not connected" path.
 * **Design:** Typed error the dispatcher branches on.
 */
export class OutboxPublisherUnavailableError extends Error {
	/**
	 * **How to use:** see the class example.
	 * **Where to use:** a publisher.
	 * **Design:** keeps the underlying cause.
	 */
	public constructor(message: string, options?: { readonly cause: Error }) {
		super(message, options);
		this.name = "OutboxPublisherUnavailableError";
	}
}

/** What the dispatcher logs of a message: its type and correlation id. */
export interface OutboxMessage {
	readonly type: string;
	readonly correlationId: string | null;
}

/**
 * Broker boundary. The message's event id is the idempotency key for every consumer.
 * Throws {@link OutboxPublisherUnavailableError} when nothing was attempted (broker unreachable).
 */
export interface OutboxPublisher<TTopic extends string, TMessage extends OutboxMessage> {
	publish(topic: TTopic, message: TMessage, partitionKey: string | null): Promise<void>;
}

/** What one sweep did. */
export interface OutboxDispatchSummary {
	readonly claimed: number;
	readonly published: number;
	readonly retried: number;
	readonly deadLettered: number;
	readonly released: number;
}

/** A stored row turned into its wire message, or why it never can be. */
export type PreparedOutboxRow<TTopic extends string, TMessage extends OutboxMessage> =
	| { readonly kind: "ready"; readonly topic: TTopic; readonly message: TMessage }
	| { readonly kind: "malformed"; readonly error: string };

/** Everything a dispatcher reads and writes. */
export interface OutboxDispatcherDependencies<TTopic extends string, TMessage extends OutboxMessage, TRoute extends string> {
	readonly store: OutboxDispatchStore<TRoute>;
	/** The rows this dispatcher claims (the broker's route). */
	readonly route: TRoute;
	readonly publisher: OutboxPublisher<TTopic, TMessage>;
	readonly clock: OutboxClock;
	readonly logger: OutboxLogSink;
	/** Re-validates a stored row into the wire message (the stable event id is the row id). */
	readonly prepare: (row: ClaimedOutboxRow) => PreparedOutboxRow<TTopic, TMessage>;
	readonly policy: OutboxRetryPolicy;
	readonly limits: OutboxDispatchLimits;
	/** A value in [0, 1) for the retry jitter. */
	readonly random: () => number;
}

/** One row's delivery outcome. */
type RowOutcome =
	| { readonly kind: "published" }
	| { readonly kind: "dead_lettered" }
	| { readonly kind: "retry_scheduled"; readonly availableAtMs: number }
	| { readonly kind: "publisher_unavailable"; readonly error: string };

/**
 * At-least-once outbox → broker dispatcher.
 *
 * Per sweep: claim due rows (lease), publish each in order, then mark them PUBLISHED. A crash between publish and mark
 * republishes the same event id later — consumers dedupe on it (inbox). Failure handling:
 * - malformed row → dead-letter now (FAILED; retrying cannot help);
 * - publish error → `attempts+1`, exponential backoff with jitter; at `maxAttempts` → dead-letter; the rest of the
 *   batch is released (not attempted) so a down broker is not hammered with one timeout per row;
 * - publisher unavailable (broker not connected, nothing sent) → the whole remaining batch is released for
 *   `baseDelayMs` WITHOUT spending an attempt — the rows stay PENDING for as long as the outage lasts.
 *
 * **How to use:** `new OutboxDispatcher({ store, route, publisher, clock, logger, prepare, policy, limits, random })`,
 * then `await dispatcher.dispatchDue()` on every tick.
 * **Where to use:** a scheduled job (one per process is enough; claims are leased, so several are safe).
 * **Design:** see the file header.
 */
export class OutboxDispatcher<TTopic extends string, TMessage extends OutboxMessage, TRoute extends string> {
	private readonly _deps: OutboxDispatcherDependencies<TTopic, TMessage, TRoute>;
	private readonly _settler: OutboxRowSettler;

	/**
	 * **How to use:** see the class example.
	 * **Where to use:** the product's outbox wiring.
	 * **Design:** constructor injection; builds its settler over the same store, clock and policy.
	 */
	public constructor(deps: OutboxDispatcherDependencies<TTopic, TMessage, TRoute>) {
		this._deps = deps;
		this._settler = new OutboxRowSettler({ store: deps.store, clock: deps.clock, logger: deps.logger, policy: deps.policy, random: deps.random });
	}

	/**
	 * One sweep: claim, publish in order, mark published, report the backlog.
	 *
	 * **How to use:** `const summary = await dispatcher.dispatchDue()`.
	 * **Where to use:** the product's scheduled dispatch job.
	 * **Design:** Template method (see the class).
	 */
	public async dispatchDue(): Promise<OutboxDispatchSummary> {
		const { store, route, clock, logger, policy, limits } = this._deps;
		const rows = await store.claimDue(limits.batchSize, clock.nowEpochMs(), limits.claimLeaseMs, route);
		const summary = { claimed: rows.length, published: 0, retried: 0, deadLettered: 0, released: 0 };
		// Published rows are marked together once the sweep ends: one transaction per sweep, not per row.
		// A crash before the mark leaves them leased; they are published again (at-least-once).
		const publishedIds: string[] = [];

		for (const [index, row] of rows.entries()) {
			const outcome = await this.dispatchRow(row);
			if (outcome.kind === "published") {
				summary.published += 1;
				publishedIds.push(row.id);
				continue;
			}
			if (outcome.kind === "dead_lettered") {
				summary.deadLettered += 1;
				continue;
			}
			if (outcome.kind === "publisher_unavailable") {
				const unattempted = rows.slice(index).map((pending: ClaimedOutboxRow): string => pending.id);
				const nowMs = clock.nowEpochMs();
				await store.release(unattempted, nowMs + policy.baseDelayMs, nowMs);
				summary.released = unattempted.length;
				logger.warn({ event: "outbox.publisher_unavailable", released: unattempted.length, retryInMs: policy.baseDelayMs, error: outcome.error });
				break;
			}
			summary.retried += 1;
			const remaining = rows.slice(index + 1).map((pending: ClaimedOutboxRow): string => pending.id);
			await store.release(remaining, outcome.availableAtMs, clock.nowEpochMs());
			summary.released = remaining.length;
			break;
		}

		if (publishedIds.length > 0) {
			await store.markPublished(publishedIds, clock.nowEpochMs());
		}
		if (summary.claimed > 0) {
			logger.log({ event: "outbox.dispatch_summary", ...summary });
		}
		await this.reportBacklog();
		return summary;
	}

	/**
	 * **Design:** prepare → publish → classify the failure.
	 */
	private async dispatchRow(row: ClaimedOutboxRow): Promise<RowOutcome> {
		const { clock, logger, publisher } = this._deps;
		const prepared = this._deps.prepare(row);
		if (prepared.kind === "malformed") {
			// The stored row can never be published — retrying cannot help.
			await this._settler.deadLetter(row, row.attempts, prepared.error, "malformed");
			return { kind: "dead_lettered" };
		}

		const startedAt = clock.nowEpochMs();
		try {
			await publisher.publish(prepared.topic, prepared.message, row.partitionKey);
		} catch (error) {
			if (error instanceof OutboxPublisherUnavailableError) {
				return { kind: "publisher_unavailable", error: error.message };
			}
			return this._settler.failed(row, caughtValueMessage(CaughtValueSchema.safeParse(error).data), "outbox.publish_failed", { topic: row.topic });
		}

		logger.log({
			event: "outbox.published",
			eventId: row.id,
			eventType: prepared.message.type,
			topic: prepared.topic,
			correlationId: prepared.message.correlationId,
			attempt: row.attempts + 1,
			durationMs: clock.nowEpochMs() - startedAt,
		});
		return { kind: "published" };
	}

	/**
	 * **Design:** warns once per sweep while the oldest pending row is older than the stale line.
	 */
	private async reportBacklog(): Promise<void> {
		const { store, clock, logger, limits } = this._deps;
		const backlog = await store.readBacklog();
		if (backlog.oldestPendingCreatedAt === null) {
			return;
		}
		const oldestPendingAgeMs = clock.nowEpochMs() - backlog.oldestPendingCreatedAt;
		if (oldestPendingAgeMs < limits.staleBacklogAgeMs) {
			return;
		}
		logger.warn({ event: "outbox.backlog_stale", pendingCount: backlog.pendingCount, oldestPendingAgeMs, deadLetteredCount: backlog.deadLetteredCount });
	}
}
