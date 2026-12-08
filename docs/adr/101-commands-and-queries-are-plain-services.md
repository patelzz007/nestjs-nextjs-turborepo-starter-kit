---
title: "ADR 101: Commands and Queries Are Plain Services"
description: Controllers, jobs and other contexts call use-case services directly. The @nestjs/cqrs command and query buses are removed context by context. Domain events, in-process integration events and the outbox stay. Supersedes ADR 059 point 1 and ADR 096.
order: 231
author: Platform Team
category: Architecture decisions
date: 1796601600000
lastUpdated: 1796688000000
editedAt: 1796688000000
coverImage: /images/covers/adr/101-commands-and-queries-are-plain-services.webp
tags:
  - adr
  - architecture
  - cqrs
  - simplification
---

## ADR metadata

| Field | Value |
| --- | --- |
| Lifecycle | Accepted |
| Implementation | Partially implemented |
| Validity | Current |
| Supersedes | [ADR 059](059-selective-cqrs-and-event-mechanisms.md) (in part), [ADR 096](096-single-port-reads-are-application-services.md) |
| Superseded by | — |
| Amends | — |
| Amended by | — |
| Last verified | 2026-12-08 |

## Revision history

| Date | Change |
| --- | --- |
| 2026-12-08 | ADR Zero: partially implemented. 17 of 23 contexts still register `@CommandHandler` / `@QueryHandler` classes; audit, catalog, feature-flags, privacy, reference-data and saved-views have none. The rest move one at a time (step 6 of the implementation checklist). |

## Status

Accepted (2026-12-07, the owner's decision D4 in
[the simplification plan](../architecture-simplification/PROPOSED-ARCHITECTURE.md)). **In progress:** contexts move
one at a time in step 6 of [the implementation checklist](../architecture-simplification/implementation.md), where the
current count of finished sub-steps is kept. Until a context has moved, its existing command and query handlers stay
as they are.

Supersedes point 1 of [ADR 059](059-selective-cqrs-and-event-mechanisms.md) (when to use a command, a query or an
application service) and all of [ADR 096](096-single-port-reads-are-application-services.md). ADR 059 points 2 to 6
(the three event mechanisms, `SystemCommandDispatcher` as the entry for jobs and cron, lazy boot work, source maps,
the N+1 check) still stand.

## Context

The audit behind the simplification plan (finding F3 in
[AUDIT.md](../architecture-simplification/AUDIT.md)) found the command bus to be a run-time lookup between a caller
and the one handler it always reaches. No handler is swapped, queued or replayed. Each use case costs a command
class, a handler class and a folder; the call graph is hidden from go-to-definition; and many handlers are a few
lines long. The bus carries no behaviour the application relies on.

## Decision

1. A use case is a method on an injectable service, called directly by its controller, job or caller. There is no
   `CommandBus` or `QueryBus` dispatch in new code.
2. A complex workflow (log-in, checkout, claim review, and similar) stays its own injectable class with one public
   method, called directly. Size and real logic decide this, not whether it reads or writes.
3. Jobs and cron still enter through `SystemCommandDispatcher` for the audit row and correlation id; it calls the
   service (`SystemCommandDispatcher.run`) instead of dispatching through the bus.
4. Domain events, in-process integration events and the transactional outbox are unchanged (ADR 059 point 2,
   ADR 015).
5. Pass-through ports and adapters, their tokens and `useFactory` wiring are removed with the bus. Ports stay only at
   vendor boundaries (email, SMS, push, storage, payments), the clock, and each context's `public-api.ts`.
6. The migration is one context per step, smallest first; every step keeps behaviour, security and 100% coverage.

## Consequences

- A request reads as one chain from controller to service to Prisma; go-to-definition works end to end.
- Two files per use case disappear as each context moves.
- During the migration the codebase holds both shapes. New code and agents follow this ADR, not the shape of a
  context that has not moved yet. `rules/30-cqrs.md` describes the old dispatch model and is subordinate to this ADR.
- When the last context moves, `@nestjs/cqrs` is removed from the API's dependencies, and this ADR's status is
  updated to say so.
