---
title: "ADR 102: A Domain Model Only Where There Are Invariants"
description: A context gets aggregates, entities, a repository interface and its implementation only when it has business rules to protect. Plain CRUD is a service calling Prisma inside the RLS transaction; there is no generic base repository. Amends ADR 058.
order: 232
author: Platform Team
category: Architecture decisions
date: 1796688000000
lastUpdated: 1796688000000
editedAt: 1796688000000
coverImage: /images/covers/adr/102-domain-model-only-where-there-are-invariants.webp
tags:
  - adr
  - architecture
  - ddd
  - simplification
---

## ADR metadata

| Field | Value |
| --- | --- |
| Lifecycle | Accepted |
| Implementation | Partially implemented |
| Validity | Current |
| Supersedes | — |
| Superseded by | — |
| Amends | [ADR 058](058-ddd-modular-monolith-bounded-contexts.md) |
| Amended by | — |
| Last verified | 2026-12-08 |

## Revision history

| Date | Change |
| --- | --- |
| 2026-12-08 | ADR Zero: partially implemented. The catalog context and the removal of the generic repository engine are built. Other contexts have not yet been reviewed against this rule; it applies to all new code now. |

## Status

Accepted (2026-12-08). Built for the catalog context (simplification step 3) and the removal of the generic
repository engine (step 4); see [the implementation checklist](../architecture-simplification/implementation.md).
Amends [ADR 058](058-ddd-modular-monolith-bounded-contexts.md) point 1.

## Context

ADR 058 put every context in four layers, and the demo catalog modelled two CRUD tables with entity wrappers,
repository interfaces, subclasses of a generic `BaseRepository` (a 12-type-parameter engine driven by about 20
callbacks), a scope and a scope factory. It was the pattern new contributors copied, yet only those two repositories
used the engine (finding F1 in [AUDIT.md](../architecture-simplification/AUDIT.md)).

## Decision

1. A context has a `domain/` layer only when it has invariants to protect: state machines, counters that must not go
   negative, compare-and-set saves, rules that span several rows. Examples that keep one: rewards, tier standing,
   claims, POS, `UserAccount`.
2. Plain CRUD (validation, uniqueness, soft delete, optimistic locking) is a service that calls Prisma inside the
   RLS-scoped transaction, with no entity and no repository interface. The catalog context is the reference:
   `apps/api/src/contexts/catalog/infrastructure/persistence/prisma-product.service.ts`.
3. Where a repository exists, it is one plain class implementing the context's own interface, bound to a
   `Prisma.TransactionClient`. There is no generic base repository; `@kit/database` keeps only plain list helpers
   (`fetchListPage`, `fieldWhere`, `buildListOrder`, `defineKeyset`, the filter translators).
4. ADR 058 points 2 to 5 stand: contexts import each other only through `public-api.ts`; domain and application code
   do not import Prisma; zod contracts may be used in the domain; handlers and services receive an `ActorContext`.

## Consequences

- A new CRUD resource needs far fewer files, and every one of them carries something real.
- The repository shape is chosen by the data's rules, so contributors must say which invariant justifies an
  aggregate.
- `rules/29-domain-driven-design.md` is general guidance and is subordinate to this ADR.
