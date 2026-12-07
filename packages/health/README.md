# `@kit/health`

Liveness, readiness and diagnostics probes for a NestJS service. `HealthService` answers five probes: liveness (never
touches a dependency), ping (the smallest possible answer, for clients that time the round trip), readiness (startup
flag, database and every registered indicator, each bounded by `HEALTH_PROBE_TIMEOUT_MS`; 503 when a **critical** one
fails), the legacy `/health` answer and the `/health/deep` diagnostics. The product registers one
`ModuleHealthIndicator` per dependency and says whether readiness depends on it.

| | |
|---|---|
| **Runtime** | Node, inside a NestJS application; `./contracts` is zod only (any runtime) |
| **Licence** | MIT. `"private": true` until the first publish (decision P4) |
| **Dependencies** | `@kit/core`; peers `zod`, `@nestjs/common` (optional — not needed by `./contracts`) |
| **Forbidden consumers** | Browser and mobile bundles may import `./contracts` only |

## Public exports

| Entry | What it gives |
|---|---|
| `@kit/health` | `HealthService` (`markReady`, `markNotReady`, `liveness`, `ping`, `readiness`, `healthCheck`, `deepHealthCheck`), `HealthProbesModule.forRoot(options)`, the tokens `HEALTH_DATABASE_PROBE` and `MODULE_HEALTH_INDICATORS`, the `ModuleHealthIndicator` port and `RegisteredModuleHealthIndicator`, `toModuleHealthDetails`, `probeWithTimeout`, `HEALTH_PROBE_TIMEOUT_MS`, and everything in `./contracts` |
| `@kit/health/contracts` | The response schemas and types: `LivenessResponseSchema`, `PingResponseSchema`, `ReadinessResponseSchema` / `ReadinessCheckSchema`, `HealthResponseSchema`, `DeepHealthResponseSchema` / `ModuleHealthSchema`, `ModuleHealthDetailValueSchema`, `HealthProbeStatusSchema` |

## Options

Through `HealthProbesModule.forRoot({ imports, database, indicators })`. The package never reads `process.env`.

| Option | What it is |
|---|---|
| `imports` | Modules whose providers the two factories inject |
| `database` | `{ useFactory, inject }` building the `ModuleHealthIndicator` that pings the database |
| `indicators` | `{ useFactory, inject }` building the `RegisteredModuleHealthIndicator[]` (name, indicator, `critical`) |

```ts
HealthProbesModule.forRoot({
	imports: [PrismaModule],
	database: { useFactory: (prisma: PrismaService) => ({ isHealthy: async () => { await prisma.$queryRaw`SELECT 1`; return true; } }), inject: [PrismaService] },
	indicators: { useFactory: (cache: CacheHealthIndicator) => [{ name: "cache", indicator: cache, critical: false }], inject: [CacheHealthIndicator] },
});
```

Mark an indicator `critical` only when the service truly cannot serve traffic without it: every instance fails a
shared dependency's probe at the same moment, so a non-essential critical indicator turns a blip into a full outage.

The routes, their auth and throttling stay in the product's controller.

## Required models

None.

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11). The routes' end-to-end tests stay in the
application.
