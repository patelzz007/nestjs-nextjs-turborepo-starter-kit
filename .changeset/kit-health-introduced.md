---
"@kit/health": minor
---

Introduce `@kit/health`: liveness, readiness and diagnostics probes for a NestJS service.

- `HealthService` (`liveness`, `ping`, `readiness`, `healthCheck`, `deepHealthCheck`, `markReady`, `markNotReady`) over a database probe and registered indicators; readiness answers 503 when startup is unfinished, shutdown began, or a **critical** probe fails, each probe bounded by `HEALTH_PROBE_TIMEOUT_MS`.
- `HealthProbesModule.forRoot({ imports, database, indicators })`, the `ModuleHealthIndicator` port, `toModuleHealthDetails`, `probeWithTimeout`.
- `@kit/health/contracts`: the probes' zod response schemas (safe in browser and mobile bundles).
