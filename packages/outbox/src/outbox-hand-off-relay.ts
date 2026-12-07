// ============================================
// outbox-hand-off-relay.ts — the outbox's relay to an in-process target (a queue, an inline sender)
// ============================================
// Same at-least-once contract as the broker dispatcher: claim (lease), hand off, mark PUBLISHED. A crash between
// hand-off and mark hands the same request off again, so the target must be idempotent (e.g. a queue job id equal to
// the request's own id). Two ways in: a sweep over due rows, and an after-commit nudge for one row by id, which races
// a concurrent sweep safely (the claim is leased and `SKIP LOCKED`).
//
// Design: Template method as a class (claim → prepare → hand off → mark); the request schema (`prepare`), the target
// (`currentTarget` — late-bound, so the relay can exist before the module that hands off loads) and the log names are
// the product's (Strategy, DIP); settling is `OutboxRowSettler`'s (SRP).

import { CaughtValueSchema, caughtValueMessage } from "@kit/core/contracts";

import type { ClaimedOutboxRow, OutboxClock, OutboxDispatchLimits, OutboxHandOffStore, OutboxLogEntry, OutboxLogSink, OutboxRetryPolicy } from "./outbox-ports";
import { OutboxRowSettler } from "./outbox-row-settler";

/** Where a relay hands a request off. Must be idempotent per request. */
export interface OutboxHandOffTarget<TRequest> {
	handOff(request: TRequest): Promise<void>;
}

/** A stored row turned into its request (with the fields worth logging), or why it never can be. */
export type PreparedHandOff<TRequest> =
	| { readonly kind: "ready"; readonly request: TRequest; readonly logFields: OutboxLogEntry }
	| { readonly kind: "malformed"; readonly error: string };

/** What happened to one row. */
export type OutboxHandOffOutcome = "handed_off" | "not_claimed" | "retry_scheduled" | "dead_lettered" | "no_target";

/** What one sweep did. */
export interface OutboxHandOffSummary {
	readonly claimed: number;
	readonly handedOff: number;
	readonly retried: number;
	readonly deadLettered: number;
	readonly released: number;
}

/** Everything a hand-off relay reads and writes. */
export interface OutboxHandOffRelayDependencies<TRequest, TRoute extends string> {
	readonly store: OutboxHandOffStore<TRoute>;
	/** The rows this relay claims. */
	readonly route: TRoute;
	/** Names its log events: `outbox.<name>_relay_summary`, `outbox.<name>_handed_off`, `outbox.<name>_hand_off_failed`. */
	readonly name: string;
	/** The registered target, or `null` while none is (the relay then does nothing). */
	readonly currentTarget: () => OutboxHandOffTarget<TRequest> | null;
	readonly prepare: (row: ClaimedOutboxRow) => PreparedHandOff<TRequest>;
	readonly clock: OutboxClock;
	readonly logger: OutboxLogSink;
	readonly policy: OutboxRetryPolicy;
	readonly limits: OutboxDispatchLimits;
	/** A value in [0, 1) for the retry jitter. */
	readonly random: () => number;
}

/** One row's outcome inside a sweep. */
type RowOutcome = { readonly kind: "handed_off" } | { readonly kind: "dead_lettered" } | { readonly kind: "retry_scheduled"; readonly availableAtMs: number };

/**
 * At-least-once outbox → in-process target relay.
 *
 * **How to use:** `new OutboxHandOffRelay({ store, route: "email", name: "email", currentTarget, prepare, clock, logger,
 * policy, limits, random })`; call `relayDue()` on a schedule and `relayOne(id)` right after the row's transaction commits.
 * **Where to use:** a destination that is not the broker (an email queue, a webhook sender).
 * **Design:** see the file header.
 */
export class OutboxHandOffRelay<TRequest, TRoute extends string> {
	private readonly _deps: OutboxHandOffRelayDependencies<TRequest, TRoute>;
	private readonly _settler: OutboxRowSettler;

	/**
	 * **How to use:** see the class example.
	 * **Where to use:** the product's outbox wiring.
	 * **Design:** constructor injection; builds its settler over the same store, clock and policy.
	 */
	public constructor(deps: OutboxHandOffRelayDependencies<TRequest, TRoute>) {
		this._deps = deps;
		this._settler = new OutboxRowSettler({ store: deps.store, clock: deps.clock, logger: deps.logger, policy: deps.policy, random: deps.random });
	}

	/**
	 * One sweep over due rows; `null` when no target is registered.
	 *
	 * **How to use:** `await relay.relayDue()`.
	 * **Where to use:** the product's scheduled relay job.
	 * **Design:** a failed hand-off releases the rest of the batch (the target is most likely down for all of them).
	 */
	public async relayDue(): Promise<OutboxHandOffSummary | null> {
		const { store, route, clock, logger, limits, name } = this._deps;
		const target = this._deps.currentTarget();
		if (target === null) {
			return null;
		}
		const rows = await store.claimDue(limits.batchSize, clock.nowEpochMs(), limits.claimLeaseMs, route);
		const summary = { claimed: rows.length, handedOff: 0, retried: 0, deadLettered: 0, released: 0 };
		for (const [index, row] of rows.entries()) {
			const outcome = await this.relayRow(target, row);
			if (outcome.kind === "handed_off") {
				summary.handedOff += 1;
				continue;
			}
			if (outcome.kind === "dead_lettered") {
				summary.deadLettered += 1;
				continue;
			}
			summary.retried += 1;
			const remaining = rows.slice(index + 1).map((pending: ClaimedOutboxRow): string => pending.id);
			await store.release(remaining, outcome.availableAtMs, clock.nowEpochMs());
			summary.released = remaining.length;
			break;
		}
		if (summary.claimed > 0) {
			logger.log({ event: `outbox.${name}_relay_summary`, ...summary });
		}
		return summary;
	}

	/**
	 * Hands off one row right after its transaction committed (the after-commit nudge).
	 *
	 * **How to use:** `await relay.relayOne(outboxEventId)`.
	 * **Where to use:** an after-commit hook of the write that enqueued the row.
	 * **Design:** `not_claimed` when a sweep got there first, or the row waits out a backoff — never a double hand-off.
	 */
	public async relayOne(outboxEventId: string): Promise<OutboxHandOffOutcome> {
		const target = this._deps.currentTarget();
		if (target === null) {
			return "no_target";
		}
		const row = await this._deps.store.claimById(outboxEventId, this._deps.clock.nowEpochMs(), this._deps.limits.claimLeaseMs);
		if (row === null) {
			return "not_claimed";
		}
		return (await this.relayRow(target, row)).kind;
	}

	/**
	 * **Design:** prepare → hand off → mark published (or settle the failure).
	 */
	private async relayRow(target: OutboxHandOffTarget<TRequest>, row: ClaimedOutboxRow): Promise<RowOutcome> {
		const { store, clock, logger, name } = this._deps;
		const prepared = this._deps.prepare(row);
		if (prepared.kind === "malformed") {
			await this._settler.deadLetter(row, row.attempts, prepared.error, "malformed");
			return { kind: "dead_lettered" };
		}
		try {
			await target.handOff(prepared.request);
		} catch (error) {
			return this._settler.failed(row, caughtValueMessage(CaughtValueSchema.safeParse(error).data), `outbox.${name}_hand_off_failed`, {});
		}
		await store.markPublished([row.id], clock.nowEpochMs());
		logger.log({ event: `outbox.${name}_handed_off`, eventId: row.id, ...prepared.logFields, attempt: row.attempts + 1 });
		return { kind: "handed_off" };
	}
}
