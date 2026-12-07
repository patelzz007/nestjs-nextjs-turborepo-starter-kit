# `@kit/core`

The kernel every bounded context builds on:

- **Domain:** the aggregate root, the domain event and the base domain error.
- **Who is acting:** the actor model and the unit-of-work port, both typed by the product's own system-operation
  catalogue.
- **Failures:** the application errors and the HTTP status helpers.
- **Running work:** the system-command runner with its audit, correlation and alert ports, the clock port, the
  in-transaction event plumbing, and two small concurrency helpers.

Its `./contracts` entry holds the vocabulary that web, mobile and server share:

- the success and error envelopes and the error codes;
- the list-query grammar (filters, sort, pagination);
- `EpochMs` and the JSON and data value schemas;
- the runtime-narrowing helpers;
- how a caught value is named in a log line.

|                         |                                                                                                                                           |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| **Runtime**             | Any: the main entry is framework-free TypeScript; `./contracts` is zod only; `./node` needs Node (`process` signals, `AsyncLocalStorage`) |
| **Licence**             | MIT. `"private": true` until the first publish (decision P4)                                                                              |
| **Dependencies**        | Peer `zod`; `nanoid` (correlation ids, `./node`)                                                                                          |
| **Forbidden consumers** | Browser bundles must not import `./node`                                                                                                  |

## Public exports

| Entry                 | What it gives                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@kit/core`           | Domain: `AggregateRoot`, `DomainEvent`, `DomainError` (narrow `code` to the product's code list in one abstract subclass)                                                                                                                                                                                                                                                                                                            |
|                       | Actors and units of work: `defineActorContext` (the actor model bound to an operation catalogue), `ActorContext<TOperation>` and its five kinds, `actingUserId`, `actingInTenant`, `RequestMetadataSchema`, `SystemOriginSchema`, `UnitOfWork<TScope, TOperation>`                                                                                                                                                                   |
|                       | Errors: `AppError` and its subclasses (`ValidationError`, `NotFoundError`, `ConflictError`, …), `STANDARD_ERROR_MESSAGES`, `HTTP_ERROR_STATUS`, `standardCodeForStatus`, `isServerErrorStatus`, `caughtErrorLogFields`, `ResponseContractViolationError`, `MissingResponseContractError`                                                                                                                                             |
|                       | Running work: `SystemCommandRunner` with `CommandAuditPort` / `COMMAND_AUDIT`, `CorrelationScopePort` / `CORRELATION_SCOPE`, `OperationalAlertPort` / `OPERATIONAL_ALERTS`; `Clock` / `CLOCK`; `TransactionalEventCollector`, `InTransactionEventHandler` / `bindInTransactionHandler`, `InTransactionEventRegistry`; `ConcurrencyLimiter`, `InFlightWork`, `mapWithConcurrency`, `rejectAfter`; `BoundedTtlCache`, `RedisNamespace` |
|                       | Caught values and headers (plan N-03): `normalizeCaughtError`, `readCaughtErrorCode`, `readCaughtErrorMessage`, `CodedErrorObjectSchema`; `readFirstHeader`, `readQueryParam`, `readReplyHeader`                                                                                                                                                                                                                                     |
| `@kit/core/node`      | (plan A-16) `runGracefulShutdown` / `registerGracefulShutdown` over `ClosableApplication`, `ShutdownReadinessProbe`, `ShutdownLog`, `ShutdownProcess`; `correlationIdFor`, `CorrelationIdSchema`, `readIncomingCorrelationId`, `generateCorrelationId`, `CORRELATION_ID_HEADER`; `AsyncLocalCorrelationScope` (a `CorrelationScopePort` over any `RequestCorrelationSource`), `currentWorkCorrelationId`                             |
| `@kit/core/contracts` | Envelopes: `createApiSuccessEnvelopeSchema`, `createApiPaginatedEnvelopeSchema`, `ApiErrorResponseSchema`, `ApiErrorCodeSchema`, `StandardApiErrorCodeSchema` / `ApiErrorCodes`                                                                                                                                                                                                                                                      |
|                       | Lists: `defineListQuery`, `listFilter`, `nestBracketQueryParams`, the sort and filter helpers and their limits                                                                                                                                                                                                                                                                                                                       |
|                       | Values: `EpochMs` / `EpochMsSchema`, `JsonValueSchema`, `DataValueSchema`, the runtime-narrowing helpers, `CaughtValueSchema`                                                                                                                                                                                                                                                                                                        |

## Binding a product's catalogue

Four of the exports above are generic over the product's own lists:

- the actor model, over its system-operation names;
- the domain error, over its error codes;
- the unit of work, over its scope and operation names;
- the system-command runner, over its operation names.

A product binds each one once and imports the bound version everywhere:

```ts
const ACTOR_MODEL = defineActorContext(SystemOperationNameSchema);
export type ActorContext = KitActorContext<SystemOperationName>;
export const ActorContextSchema = ACTOR_MODEL.actorContextSchema;

export abstract class DomainError extends KitDomainError {
	public abstract override readonly code: ErrorCode;
}

export type UnitOfWork<TScope> = KitUnitOfWork<TScope, SystemOperationName>;
```

A system actor whose operation is not in the catalogue then neither typechecks nor validates.

## Options

None: nothing here is configured. The catalogues are passed to `defineActorContext` and `SystemCommandRunner`.

## Required models

None.

## Tests

Unit tests in `__tests__/`, at 100% on all four coverage metrics (R11).
