// ============================================
// outbox-ports.ts — what an outbox relay reads and writes, and its policies
// ============================================
// The transactional outbox (ADR 015 pattern): the product writes an event row in the same transaction as the change
// it describes; a relay later claims due rows, delivers them at least once, in order, with per-row retries and
// dead-lettering. Everything product-specific — the table, the topics, the wire message, which rows a relay may claim
// (its route) — comes in through these ports.
//
// Design: Ports (DIP — the relays depend on these interfaces, never on an ORM or a broker), ISP (the hand-off relay
// needs one more method, declared on its own store).

import type { JsonValue } from "@kit/core/contracts";

/** One claimed row, exactly as stored — validated by the product's `prepare` before it is delivered. */
export interface ClaimedOutboxRow {
	readonly id: string;
	readonly topic: string;
	readonly partitionKey: string | null;
	readonly attempts: number;
	readonly payload: JsonValue;
}

/** The outbox's size, for the stale-backlog warning. */
export interface OutboxBacklog {
	readonly pendingCount: number;
	readonly oldestPendingCreatedAt: number | null;
	readonly deadLetteredCount: number;
}

/**
 * Row-state transitions every relay drives (the product's outbox table). `TRoute` names which rows one claim may take:
 * each relay claims only its own route, so an outage of one destination never holds back another's rows.
 */
export interface OutboxDispatchStore<TRoute extends string> {
	claimDue(limit: number, nowMs: number, leaseMs: number, route: TRoute): Promise<readonly ClaimedOutboxRow[]>;
	/** Marks every row in `ids` published, in one transaction (a sweep marks its whole batch at once). */
	markPublished(ids: readonly string[], nowMs: number): Promise<void>;
	scheduleRetry(id: string, attempts: number, error: string, availableAtMs: number, nowMs: number): Promise<void>;
	release(ids: readonly string[], availableAtMs: number, nowMs: number): Promise<void>;
	markDeadLettered(id: string, attempts: number, error: string, nowMs: number): Promise<void>;
	readBacklog(): Promise<OutboxBacklog>;
}

/** The hand-off relay's store: a dispatch store that can also claim one row by id (the after-commit nudge). */
export interface OutboxHandOffStore<TRoute extends string> extends Omit<OutboxDispatchStore<TRoute>, "readBacklog"> {
	/** Claims ONE due row of the relay's route by id; `null` when it is not due, not pending, or already claimed. */
	claimById(id: string, nowMs: number, leaseMs: number): Promise<ClaimedOutboxRow | null>;
}

/** The relays' clock. */
export interface OutboxClock {
	nowEpochMs(): number;
}

/** One structured log line. */
export type OutboxLogEntry = Readonly<Record<string, string | number | null>>;

/** Structured log sink (a Nest `Logger` satisfies it). */
export interface OutboxLogSink {
	log(entry: OutboxLogEntry): void;
	warn(entry: OutboxLogEntry): void;
	error(entry: OutboxLogEntry): void;
}

/** How a failing row is retried. */
export interface OutboxRetryPolicy {
	/** Delivery attempts before a row is dead-lettered (status FAILED). */
	readonly maxAttempts: number;
	readonly baseDelayMs: number;
	readonly maxDelayMs: number;
	/** ± fraction of the computed delay applied as random jitter. */
	readonly jitterRatio: number;
}

/** How much one sweep takes. */
export interface OutboxDispatchLimits {
	readonly batchSize: number;
	/** How long a claimed row stays invisible to other sweepers — must exceed a batch's delivery time. */
	readonly claimLeaseMs: number;
	/** Oldest-pending age past which every sweep warns (`outbox.backlog_stale`). */
	readonly staleBacklogAgeMs: number;
}
