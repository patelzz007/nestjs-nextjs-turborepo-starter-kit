// The kernel every bounded context builds on: domain primitives and errors, the actor model, the unit-of-work and
// clock ports, the system-command runner, the in-transaction event plumbing and the small concurrency helpers.
// Framework-free; the browser-safe vocabulary (envelopes, error codes, JSON, time) is the `./contracts` entry.
export {
	actingInTenant,
	actingUserId,
	defineActorContext,
	RequestMetadataSchema,
	SystemOriginSchema,
	type ActorContext,
	type ActorContextModel,
	type AnonymousActorContext,
	type ApiKeyActorContext,
	type RequestMetadata,
	type SystemActorContext,
	type SystemOrigin,
	type TokenSubjectActorContext,
	type UserActorContext,
} from "./application/actor-context";
export type { ChannelSendResult } from "./application/channel-send-result";
export { CLOCK, type Clock } from "./application/clock.port";
export { ConcurrencyLimiter } from "./application/concurrency-limiter";
export {
	AppError,
	AppErrorHttpStatusSchema,
	AppVersionUnsupportedError,
	AuthenticationError,
	AuthorizationError,
	ConflictError,
	DependencyUnavailableError,
	ExternalServiceError,
	NotFoundError,
	RateLimitError,
	ValidationError,
	type AppErrorOptions,
	type AppErrorOverrides,
} from "./application/errors/app-error";
export { caughtErrorLogFields, type CaughtErrorLogFields } from "./application/errors/caught-error-log";
export {
	CODED_ERROR_FALLBACK_MESSAGE,
	CodedErrorObjectSchema,
	normalizeCaughtError,
	readCaughtErrorCode,
	readCaughtErrorMessage,
	type CodedErrorObject,
} from "./application/errors/caught-error";
export { readFirstHeader, readQueryParam, readReplyHeader, type QueryValues } from "./application/http-headers";
export { purgeInBatches, type BatchedPurgePolicy, type BatchedPurgeResult, type BatchedPurgeStopReason, type PurgeBatch } from "./application/batched-purge";
export { mapWithConcurrency } from "./application/map-with-concurrency";
export { rejectAfter } from "./application/promise-timeout";
export {
	HTTP_CLIENT_ERROR_MIN_STATUS,
	HTTP_ERROR_STATUS,
	HTTP_SERVER_ERROR_MIN_STATUS,
	HTTP_STATUS_UPGRADE_REQUIRED,
	isServerErrorStatus,
	standardCodeForStatus,
	type AppErrorHttpStatus,
	type HttpErrorStatusTable,
} from "./application/errors/http-status";
export { MAX_LOGGED_RESPONSE_ISSUES, MissingResponseContractError, ResponseContractViolationError } from "./application/errors/response-contract.error";
export { STANDARD_ERROR_MESSAGES } from "./application/errors/standard-error-messages";
export {
	bindInTransactionHandler,
	type BoundInTransactionHandler,
	type InTransactionEventHandler,
	type ScopeFactory,
} from "./application/events/in-transaction-event-handler";
export { InTransactionEventRegistry } from "./application/events/in-transaction-event-registry";
export { TransactionalEventCollector } from "./application/events/transactional-event-collector";
export { InFlightWork } from "./application/in-flight-work";
export {
	COMMAND_AUDIT,
	SystemCommandAuditEntrySchema,
	SystemCommandOriginSchema,
	SystemCommandOutcomeSchema,
	type CommandAuditPort,
	type SystemCommandAuditEntry,
	type SystemCommandOrigin,
} from "./application/ports/command-audit.port";
export { CORRELATION_SCOPE, type CorrelationScopePort } from "./application/ports/correlation-scope.port";
export { OPERATIONAL_ALERTS, type OperationalAlert, type OperationalAlertPort } from "./application/ports/operational-alert.port";
export { commandInput, SystemCommandRunner, UNSERIALIZABLE_COMMAND_INPUT, type SystemCommandRunnerDependencies } from "./application/system-command-runner";
export type { UnitOfWork } from "./application/unit-of-work.port";
export { RedisNamespace } from "./cache/redis-namespace";
export { BoundedTtlCache, type BoundedTtlCacheDiagnostics, type BoundedTtlCacheOptions, type BoundedTtlCapacityPolicy } from "./cache/bounded-ttl-cache";
export { AggregateRoot } from "./domain/aggregate-root";
export { DomainError, type DomainErrorDetails } from "./domain/domain-error";
export { DomainEvent } from "./domain/domain-event";
