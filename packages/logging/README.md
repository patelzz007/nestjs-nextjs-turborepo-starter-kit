# `@kit/logging`

Structured logging for NestJS services:

- **`LogService`** — `info` / `warn` / `error` with a logger context, an explicit user id and structured metadata.
  Every line written inside a request carries that request's identifying fields (correlation id, user, tenant — what
  the product's `LogFieldsSource` answers), and metadata is redacted with `@kit/audit`'s rules before it is printed.
- **`LoggerOperationalAlerts`** — `@kit/core`'s `OperationalAlertPort` as one `error` line marked `alert: true`, so
  on-call alerting matches one field.
- **Memory-leak detection** — `MemoryMonitorService` watches the heap right after each major GC (the live set) and
  warns once per window while the post-GC floor keeps rising past a threshold; `HeapGrowthDetector` is the pure
  decision, `NodePostGcHeapProbe` the Node sampler.

| | |
|---|---|
| **Runtime** | Node, NestJS |
| **Licence** | MIT. `"private": true` until the first publish (decision P4) |
| **Dependencies** | `@kit/audit` (redaction), `@kit/core` (the alert port); peers `@nestjs/common`, `zod` |
| **Forbidden consumers** | Browser bundles |

## Public exports

| Entry | What it gives |
|---|---|
| `@kit/logging` | `LoggingModule.forRoot(options)`, `OperationalAlertsLogModule`; `LogService`, `LogOptionsSchema`, `LogMetadataSchema`, `LogFields`, `LogFieldsSource`, `LOG_FIELDS_SOURCE`; `LoggerOperationalAlerts`; `MemoryMonitorService`, `MEMORY_MONITOR_OPTIONS`, `MemoryMonitorOptions`, `HeapGrowthDetector`, `HeapGrowthDetectionOptions`, `NodePostGcHeapProbe`, `POST_GC_HEAP_PROBE` |

## Getting started

```ts
@Module({
	imports: [
		LoggingModule.forRoot({
			// Adapter over your request context: the fields every line inside a request carries.
			logFieldsSource: { useFactory: (context: RequestContext) => ({ logFields: () => context.fields() }), inject: [RequestContext] },
			memoryMonitor: {
				useFactory: (config: Config) => ({ enabled: config.memoryMonitoring, leakDetection: { warmupMs: 300_000, windowMs: 1_800_000, growthThresholdMb: 64 } }),
				inject: [Config],
			},
		}),
	],
})
export class AppModule {}

// Anywhere:
this._log.warn("Retrying delivery", { context: "Email", metadata: { attempt: 2 }, trace: error.stack });
```

A module that raises operational alerts imports `OperationalAlertsLogModule` and injects `OPERATIONAL_ALERTS`.

## Line format

`message | {"correlationId":"…","userId":"…","tenantId":"…", …metadata}` — the request fields first (in the source's
order), an explicit `userId` option in place of the request's, then the redacted metadata. One printed line per call,
under the call's context (the service's name by default).

## Options

Passed in by the caller, validated by zod (R7). The package never reads `process.env`.

## Tests

Unit tests in `__tests__/` beside the code, 100% on all four coverage metrics (R11). The post-GC probe's spec forces a
real major GC, so `vitest.config.ts` runs workers with `--expose-gc`.

## Design

Every function and class carries its OOP / SOLID note (`workspace/require-design-doc`, decision E7): Facade over Nest's
`Logger`, Flyweight loggers per context, DIP for the request fields, the memory options and the GC probe, Builder for
the dynamic module, ISP for the separate alerts module.
