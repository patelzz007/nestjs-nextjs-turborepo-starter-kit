// @kit/outbox — the transactional outbox's relays: to a broker (`OutboxDispatcher`), to an in-process target
// (`OutboxHandOffRelay`), the retry / dead-letter policy they share (`OutboxRowSettler`), and the retention that keeps
// the table bounded (`OutboxRetention`). The table, topics, messages and routes are the product's, through ports.
export {
	OutboxDispatcher,
	OutboxPublisherUnavailableError,
	type OutboxDispatcherDependencies,
	type OutboxDispatchSummary,
	type OutboxMessage,
	type OutboxPublisher,
	type PreparedOutboxRow,
} from "./outbox-dispatcher";
export {
	OutboxHandOffRelay,
	type OutboxHandOffOutcome,
	type OutboxHandOffRelayDependencies,
	type OutboxHandOffSummary,
	type OutboxHandOffTarget,
	type PreparedHandOff,
} from "./outbox-hand-off-relay";
export type {
	ClaimedOutboxRow,
	OutboxBacklog,
	OutboxClock,
	OutboxDispatchLimits,
	OutboxDispatchStore,
	OutboxHandOffStore,
	OutboxLogEntry,
	OutboxLogSink,
	OutboxRetryPolicy,
} from "./outbox-ports";
export {
	OutboxRetention,
	type OutboxRetentionDependencies,
	type OutboxRetentionPolicy,
	type OutboxRetentionStore,
	type OutboxRetentionSummary,
	type OutboxStatusPurgeSummary,
	type SettledOutboxStatus,
} from "./outbox-retention";
export { computeOutboxRetryDelayMs, OutboxRowSettler, type OutboxDeadLetterReason, type OutboxFailureOutcome, type OutboxRowSettlerDependencies } from "./outbox-row-settler";
