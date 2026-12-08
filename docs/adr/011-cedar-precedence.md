---
title: "ADR 011: Cedar ABAC Precedence and Policy Governance"
description: Architecture decision record for in-process Cedar evaluation with platform guardrails and structured tenant policy authoring.
order: 106
author: Backend Team
category: Architecture decisions
date: 1772928000000
lastUpdated: 1772928000000
editedAt: 1795627860000
coverImage: /images/covers/adr/011-cedar-precedence.webp
tags:
  - adr
  - authorization
  - cedar
  - abac
---

## ADR metadata

| Field | Value |
| --- | --- |
| Lifecycle | Superseded |
| Implementation | Not applicable |
| Validity | Historical |
| Supersedes | — |
| Superseded by | [ADR 067](067-unified-authorization-model.md) |
| Amends | — |
| Amended by | — |
| Last verified | 2026-12-08 |

**Status:** Superseded by [ADR 067](067-unified-authorization-model.md) (Cedar removed in Phase 4, 2026-10-28)\
**Date:** 2026-09-13\
**Deciders:** Backend Team

## Context

The repository stored `Permission.conditions` JSON but never evaluated ABAC at runtime. Merchant capabilities used fixed role mappings. Production requires dynamic policies with safe publication and sub-second revocation.

## Decision

### Engine

- **Cedar** evaluates authorization in-process inside API and workers.
- Policy bundles are versioned, signed, cached with bounded TTL, and invalidated via outbox + Redis pub/sub.

### Precedence

1. Platform guardrail policies are **non-bypassable** (forbid wins).
2. Tenant policies may only **further restrict** within guardrails.
3. Explicit deny at any layer wins.
4. Undecidable, missing attributes, or engine errors → **deny** (fail closed).

### Authoring

| Layer | Authoring |
| --- | --- |
| Platform guardrails | Developers (immutable at runtime) |
| Platform dynamic | Platform security admins via structured builder |
| Tenant dynamic | Tenant policy admins via structured builder only (no raw Cedar) |

### Publication pipeline

Draft → validate schema → simulate impact (including last-admin checks) → approve → version → publish → audit → rollback.

### List authorization

Constrained policy templates compile to tenant-scoped SQL visibility predicates. Cedar performs final per-resource action decisions. Never fetch-and-filter unbounded tenant datasets through Cedar alone.

## Consequences

### Positive

- Formal semantics for complex authorization.
- Tenant self-service within guardrails.

### Negative

- Significant control-plane complexity vs fixed RBAC.

## References

- `apps/api/src/modules/authorization-cedar/`
- `packages/shared/src/schemas/domain/organization/authorization-policy.ts`
- ADR 001 (RBAC remains for platform catalog; Cedar layers on organization resources)
