---
title: "ADR 105: NestJS Stays the Backend; the Go Migration Is on Hold"
description: The owner approved moving the backend from NestJS and Prisma to Go, Gin, ent and Atlas on 2026-11-21, then put it on hold on 2026-12-07. NestJS, Prisma 7 and PostgreSQL remain the backend. The Go plan is kept as a reference; restarting it needs a new ADR.
order: 255
author: Platform Team
category: Architecture decisions
date: 1796688000000
lastUpdated: 1796688000000
editedAt: 1796688000000
coverImage: /images/covers/adr/105-nestjs-stays-the-backend-go-migration-on-hold.webp
tags:
  - adr
  - architecture
  - backend
  - go
  - nestjs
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

## Status

Accepted (2026-12-08, the owner's answer Q-4 in
[the ADR update plan](../documentation-overhaul/ADR-UPDATE-PLAN.md)). It records two decisions the owner had already
made but no ADR held: the approval of the Go migration (2026-11-21) and its hold (2026-12-07, decision D1 in
[the simplification plan](../architecture-simplification/PROPOSED-ARCHITECTURE.md)).

## Context

On 2026-11-21 the owner approved replacing the NestJS API with Go: Gin for HTTP, ent and Atlas instead of Prisma,
Zod in `packages/shared` as the contract source, and every backend program (`apps/api`, `packages/messaging`,
`apps/analytics-consumer`, `apps/server-agent`, `apps/load-runner`) ported. Phase 0 produced
[the migration plan](../architecture/go-migration-plan.md). No Go backend code was written: `apps/api-go` was never
created.

On 2026-12-07 the owner put the migration on hold: "As of now it's safe to assume that it isn't. It's under KIV
status as of now." The NestJS simplification (no command bus, no generic repository engine, RabbitMQ removed) went
ahead instead, on NestJS ([ADR 101](101-commands-and-queries-are-plain-services.md),
[ADR 102](102-domain-model-only-where-there-are-invariants.md), [ADR 103](103-rabbitmq-removed.md)).

A reversed major direction with no record misleads anyone who finds the plan: it reads as the future of the
backend.

## Decision

1. **NestJS, Prisma 7 and PostgreSQL remain the backend.** New backend work is written for NestJS and follows the
   rules in `rules/02-backend-nestjs.md` and `rules/08-database-prisma.md`. No other ORM (ent, Drizzle, or any
   other) is introduced.
2. **The Go migration is on hold** ("kept in view"): not cancelled, not scheduled. Nothing in the repository may
   depend on it.
3. **The plan is kept as a reference**, marked on hold at its top. Its dates (2026-12-18, then 2027-02-05 to
   mid-May 2027) are no longer planned.
4. **Restarting it needs a new ADR** that supersedes this one, written and approved before any Go backend code.
5. Standalone programs may still be written in Go where that was already decided (`apps/security-doctor`); this
   ADR is about the API and the programs that share its code.

## Alternatives

| Option | Why not |
| --- | --- |
| Leave the hold only in the plan and a history note | The plan has a status line, but the ADR index had no record, so the decision trail showed only "approved". |
| Mark the plan's approval as Rejected | It was not rejected; it is paused, and the owner may resume it. |

## Consequences

- The simplification makes a later migration smaller: fewer layers to port and less parity to prove.
- Agents must not start Go backend work, or design NestJS code "ready for Go", from the plan.
- If the decision changes, the plan needs a fresh look: it predates the RabbitMQ removal and the simplification.
