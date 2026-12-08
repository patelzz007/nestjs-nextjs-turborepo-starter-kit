---
title: "ADR 006: Module-Level Health Indicators"
description: Architecture decision record for implementing per-module health indicators with aggregated deep health checks.
order: 101
author: Backend Team
category: Architecture decisions
date: 1788220800000
lastUpdated: 1790812800000
editedAt: 1795627860000
coverImage: /images/covers/adr/006-module-health-indicators.webp
tags:
  - adr
  - health
  - monitoring
  - observability
---

## ADR metadata

| Field | Value |
| --- | --- |
| Lifecycle | Accepted |
| Implementation | Implemented |
| Validity | Current |
| Supersedes | — |
| Superseded by | — |
| Amends | — |
| Amended by | — |
| Last verified | 2026-12-08 |

**Status:** Accepted. The `rabbitmq` indicator below was removed with RabbitMQ on 2026-12-08 ([ADR 103](103-rabbitmq-removed.md)); the rest stands.\
**Date:** 2026-08-24\
**Deciders:** Backend Team

## Context

The `/health` endpoint checks basic DB connectivity. But production systems need deeper observability:

- Is the authorization system operational?
- Are notifications being sent?
- Is the geo data service responsive?

## Decision

Implement **module-level health indicators** that:

1. Each module exposes a `HealthIndicator` class
2. Health indicators are aggregated in a central `HealthService`
3. `/health/deep` returns per-module health status
4. Health checks are lightweight (cached, fast-fail)

```typescript
// Example: AuthorizationHealthIndicator
@Injectable()
export class AuthorizationHealthIndicator {
  async isHealthy(): Promise<boolean> {
    const role = await this.prisma.role.findFirst({ where: { isDeleted: false } });
    return role !== null;
  }
}
```

## Update (2026-10-01): liveness, readiness and indicator criticality

- `GET /health/live` (liveness) never touches the database or the readiness flag.
- `GET /health/ready` (readiness) answers 503 — with every probe in `error.details.checks` —\
when startup has not finished / shutdown began, the database does not answer within 2 s, or\
a **critical** indicator fails. `/health` and `/health/deep` stay as deprecated aliases.
- Each registered indicator now declares `critical`. The bundled messaging indicators (queue,\
Kafka, RabbitMQ) are non-critical: a shared broker failing would otherwise take every\
instance out of rotation at once. Details: [API Routes → Health probes](../technical/api/routes.md).

## Update (2026-12-06): the engine is the `@kit/health` package

- `HealthService`, the `ModuleHealthIndicator` port, the probe timeout and the probes' response contracts\
(`@kit/health/contracts`, re-exported by `@workspace/shared`) live in `packages/health`.
- The API wires it with `HealthProbesModule.forRoot({ imports, database, indicators })`: the database probe is a\
`SELECT 1` adapter over Prisma, and the registered indicators (with their `critical` flags) stay in the API.
- The routes, their `@Public()` marker and their throttling stay in the API's `HealthController`.

## Consequences

### Positive

- **Observability:** Per-module health visibility
- **Debugging:** Quick identification of failing components
- **Monitoring:** Integration with Prometheus/Grafana
- **Reliability:** Fast-fail prevents cascade failures

### Negative

- **Complexity:** Each module must implement health indicator
- **Overhead:** Additional DB queries on health checks
- **Maintenance:** Health indicators must be kept up-to-date

### Mitigations

- Health checks are cached (5-minute TTL)
- Health indicators are simple (1-2 queries max)
- Health checks are optional (modules can skip)

## Alternatives Considered

1. **Centralized health check:** Simple but doesn't identify failing modules
2. **External monitoring:** Requires infrastructure, overkill for development
3. **Logging only:** No structured health data

## References

- NestJS Health Checks: [https://docs.nestjs.com/recipes/health-check](https://docs.nestjs.com/recipes/health-check)
- Prometheus Health: [https://prometheus.io/docs/guides/platforms/](https://prometheus.io/docs/guides/platforms/)
