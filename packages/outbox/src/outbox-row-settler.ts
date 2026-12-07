// ============================================
// outbox-row-settler.ts — what happens to a row that could not be delivered
// ============================================
// Both relays (to a broker, and hand-off to an in-process target) settle a failed row the same way: a malformed row is
// dead-lettered at once; a delivery failure spends an attempt with exponential backoff and jitter, and at
// `maxAttempts` the row is dead-lettered.
//
// Design: SRP (one class owns retry/dead-letter policy), shared by composition (DRY — neither relay re-implements it).

import type { ClaimedOutboxRow, OutboxClock, OutboxDispatchStore, OutboxLogEntry, OutboxLogSink, OutboxRetryPolicy } from "./outbox-ports";

/** Exponential growth factor of the backoff. */
const BACKOFF_MULTIPLIER = 2;

/** Why a row was dead-lettered. */
export type OutboxDeadLetterReason = "malformed" | "max_attempts_exceeded";

/** A failed delivery's outcome: dead-lettered, or due again at `availableAtMs`. */
export type OutboxFailureOutcome = { readonly kind: "dead_lettered" } | { readonly kind: "retry_scheduled"; readonly availableAtMs: number };

/**
 * Exponential backoff with jitter, capped: `base × 2^(attempt-1)` clamped to `maxDelayMs`, then ±`jitterRatio`.
 * `random` returns a value in [0, 1).
 *
 * **How to use:** `computeOutboxRetryDelayMs(policy, attempts, Math.random)`.
 * **Where to use:** {@link OutboxRowSettler}; tests that pin the schedule.
 * **Design:** Pure function (randomness injected).
 */
export function computeOutboxRetryDelayMs(policy: OutboxRetryPolicy, attempt: number, random: () => number): number {
	const exponential = policy.baseDelayMs * BACKOFF_MULTIPLIER ** Math.max(0, attempt - 1);
	const capped = Math.min(exponential, policy.maxDelayMs);
	const jitter = capped * policy.jitterRatio * (random() * BACKOFF_MULTIPLIER - 1);
	return Math.max(0, Math.round(capped + jitter));
}

/** What the settler writes and logs through. */
export interface OutboxRowSettlerDependencies {
	readonly store: Pick<OutboxDispatchStore<string>, "scheduleRetry" | "markDeadLettered">;
	readonly clock: OutboxClock;
	readonly logger: OutboxLogSink;
	readonly policy: OutboxRetryPolicy;
	/** A value in [0, 1) for the retry jitter. */
	readonly random: () => number;
}

/**
 * Settles rows that could not be delivered.
 *
 * **How to use:** `const settler = new OutboxRowSettler({ store, clock, logger, policy, random });` then
 * `await settler.deadLetter(row, row.attempts, error, "malformed")` or `await settler.failed(row, error, event, fields)`.
 * **Where to use:** inside a relay, after a delivery attempt.
 * **Design:** see the file header.
 */
export class OutboxRowSettler {
	private readonly _deps: OutboxRowSettlerDependencies;

	/**
	 * **How to use:** see the class example.
	 * **Where to use:** a relay's constructor.
	 * **Design:** constructor injection (DIP).
	 */
	public constructor(deps: OutboxRowSettlerDependencies) {
		this._deps = deps;
	}

	/**
	 * Dead-letters the row now and logs `outbox.dead_lettered`.
	 *
	 * **How to use:** `await settler.deadLetter(row, attempts, error, "malformed")`.
	 * **Where to use:** a row that can never be delivered, or one out of attempts.
	 * **Design:** one terminal transition.
	 */
	public async deadLetter(row: ClaimedOutboxRow, attempts: number, error: string, reason: OutboxDeadLetterReason): Promise<void> {
		await this._deps.store.markDeadLettered(row.id, attempts, error, this._deps.clock.nowEpochMs());
		this._deps.logger.error({ event: "outbox.dead_lettered", eventId: row.id, topic: row.topic, reason, attempts, error });
	}

	/**
	 * Spends one attempt: schedules a retry with backoff (logging `failureEvent` with `fields`), or dead-letters the row
	 * once it is out of attempts.
	 *
	 * **How to use:** `const outcome = await settler.failed(row, message, "outbox.publish_failed", { topic: row.topic })`.
	 * **Where to use:** after a delivery threw.
	 * **Design:** policy in one place (the relays only name their log event).
	 */
	public async failed(row: ClaimedOutboxRow, error: string, failureEvent: string, fields: OutboxLogEntry): Promise<OutboxFailureOutcome> {
		const { store, clock, logger, policy, random } = this._deps;
		const attempts = row.attempts + 1;
		if (attempts >= policy.maxAttempts) {
			await this.deadLetter(row, attempts, error, "max_attempts_exceeded");
			return { kind: "dead_lettered" };
		}
		const nowMs = clock.nowEpochMs();
		const delayMs = computeOutboxRetryDelayMs(policy, attempts, random);
		const availableAtMs = nowMs + delayMs;
		await store.scheduleRetry(row.id, attempts, error, availableAtMs, nowMs);
		logger.warn({ event: failureEvent, eventId: row.id, ...fields, attempt: attempts, maxAttempts: policy.maxAttempts, retryInMs: delayMs, error });
		return { kind: "retry_scheduled", availableAtMs };
	}
}
