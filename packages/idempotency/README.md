# `@kit/idempotency`

HTTP request idempotency with the `Idempotency-Key` header (ADR 061). A client sends a key with a state-changing request. The first request with that key runs, and its response is stored. An identical retry gets the stored response back without running again. The same key on a different request is refused. A duplicate that arrives while the first is still running waits for it (no polling), then replays its response. Where records live, which caller and tenant a scope names, and how the HTTP layer applies it stay in the product.

| | |
|---|---|
| **Runtime** | Node (`./contracts`: anywhere) |
| **Licence** | MIT. `"private": true` until the first publish (decision P4) |
| **Forbidden consumers** | Browser and mobile bundles may import `./contracts` only (listed in `SERVER_ONLY_KIT_PACKAGES`) |

## Public exports

| Entry | What it gives |
|---|---|
| `@kit/idempotency` | `IdempotencyLedger`, the `IdempotencyRecordStore` and `IdempotencyKeyLocks` ports, `PostgresIdempotencyKeyLocks`, `advisoryLockKey`, `parseIdempotencyKeyHeader`, `IdempotencyKeySchema`, `canonicalJson`, `hashIdempotentRequest`, `readIdempotentRequestBody`, `buildIdempotencyScope`, the six errors |
| `@kit/idempotency/contracts` | `IDEMPOTENCY_KEY_HEADER`, `IDEMPOTENT_REPLAYED_HEADER` |
| `@kit/idempotency/nest` | `IdempotencyInterceptor` (the global interceptor that runs the protocol), `@IdempotentRoute()`, `IDEMPOTENT_OPTIONS_METADATA`, the `IDEMPOTENCY_LEDGER` and `IDEMPOTENCY_HTTP_PORTS` tokens, the `IdempotencyHttpPorts` port. Needs the optional peers `@nestjs/common`, `@nestjs/core` and `rxjs` |

## How a key moves

| State | Next request with the same key | Result |
|---|---|---|
| none, or expired | any | runs; record IN_PROGRESS with a lease and a fresh fencing token |
| IN_PROGRESS (holder alive) | identical | waits on the key lock up to `duplicateWaitMs`, then replays (or runs, if the holder failed); still held → 409 in progress |
| IN_PROGRESS (holder died) | identical | 409 in progress until the lease expires |
| COMPLETED | identical | the stored response, not run again |
| any unexpired | different method, URL or body | 409 key reused |

## Binding it

The product supplies the record store (one atomic statement per method), the lock pool, the timings, a clock and a token source:

```ts
@Injectable()
export class IdempotencyLedgerService extends IdempotencyLedger {
	public constructor(@Inject(IdempotencyRecordRepository) records: IdempotencyRecordStore, @Inject(IDEMPOTENCY_KEY_LOCKS) locks: IdempotencyKeyLocks) {
		super({ records, locks, timing: { duplicateWaitMs: 5_000, inProgressLeaseMs: 60_000, retentionMs: 86_400_000 }, now: Date.now, newToken: randomUUID });
	}
}
```

Give `PostgresIdempotencyKeyLocks` a dedicated pool on a real session (never a transaction pooler): a held lock pins its connection for the length of the handler. Call `close()` once the HTTP server has closed.

### The NestJS interceptor

`@kit/idempotency/nest` runs the whole HTTP protocol: it reads the key, refuses a non-JSON body (415), fingerprints the request, asks the ledger, replays a stored response with `Idempotent-Replayed: true` and the `Retry-After` hint, and stores the handler's result. The product answers four questions through `IdempotencyHttpPorts`:

| Port | What the product answers |
|---|---|
| `scopeOf(request, routeTemplate)` | the key's namespace: the server-verified caller, tenant and route (never raw headers) |
| `correlationId()` | the current request's correlation id, for the interceptor's log lines |
| `replayCorrelationId(request)` | the id to stamp into a replayed envelope's `meta` (the retry's own, not the first request's) |
| `toStorableBody(result)` | the handler's result in its wire form, or `null` when it has none (refused as not storable) |

```ts
@Module({
	providers: [
		IdempotencyLedgerService,
		{ provide: IDEMPOTENCY_LEDGER, useExisting: IdempotencyLedgerService },
		{ provide: IDEMPOTENCY_HTTP_PORTS, useFactory: apiIdempotencyHttpPorts, inject: [RequestContextService] },
	],
	exports: [IDEMPOTENCY_LEDGER, IDEMPOTENCY_HTTP_PORTS],
})
export class IdempotencyCoreModule {}

// AppModule: { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor }, outside the response-envelope interceptor.
// Routes: @IdempotentRoute() or @IdempotentRoute({ required: true }) — compose it with your own @ApiHeader(...) text.
```

## Options

All passed in by the caller: timings, clock, token source, the scope's maximum length, the lock pool and log. The package never reads `process.env`.

## Required models

One table the product owns, unique on (scope, key), with a request hash, a lease token, a status (`IN_PROGRESS` / `COMPLETED`), the stored response and an expiry. The starter's is `PlatformResourceIdempotencyRecord`.

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11). Database and HTTP end-to-end tests stay in the application that uses the package.
