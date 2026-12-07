---
title: Proposed simplified architecture
description: The target architecture (2026-12-07) after the simplification audit — one modular NestJS monolith with plain services over Prisma inside the RLS transaction, ports only at real swap points, no command bus, one Redis, no Kafka or RabbitMQ — and the incremental order to get there. Awaiting owner review.
order: 241
author: Platform Team
category: Architecture
date: 1796601600000
lastUpdated: 1796601600000
editedAt: 1796601600000
coverImage: /images/covers/architecture-simplification/PROPOSED-ARCHITECTURE.webp
tags:
  - architecture
  - simplification
  - plan
---

**Status (2026-12-07): proposal, awaiting review.** It builds on the evidence in [AUDIT.md](./AUDIT.md).
Items that depend on an open decision (D1–D7 in the audit) are marked.

**Owner answers (2026-12-07) override the sections below where they conflict:**

| Decision | Answer | What changes here |
|---|---|---|
| D1 Go migration | **KIV (on hold); assume not happening** | All backend steps go ahead on NestJS |
| D2 kits published / split | **yes** | Section 4's "fold" and "retire `effect`" columns no longer apply. Kits stay packages with their full vendor APIs; `api-client-kit` stays separate. |
| D3 Kafka + analytics-consumer | **keep**, for internal admin analytics | Section 5 keeps Kafka; the "Remove" column is RabbitMQ only |
| D4 CQRS bus | remove everywhere, one context at a time | as in 2.5 |
| D5 faker | `@faker-js/faker` | as planned |
| D6 doc template | drop | as planned |
| D7 coverage | 100% on all four metrics | section 6 reads "100%" |

## 1. The shape in one picture

```mermaid
flowchart TB
  subgraph Apps
    NEXT["Next.js apps (web · admin · merchant)<br/>Server Components prefetch · TanStack Query · URL state · CASL projection"]
    EXPO["Expo app"]
  end
  NEXT & EXPO -->|"typed client from Zod contracts (@workspace/api-client)"| API
  subgraph API["apps/api — NestJS modular monolith"]
    direction TB
    MW["Platform pipeline (unchanged): RLS interceptor → auth guards → authorization kernel → rate limit → Zod validation → audit"]
    MW --> CTRL["Controller"]
    CTRL --> SVC["@Injectable() service<br/>(business rules; Prisma inside db.run/db.runAs)"]
    SVC -. only where behaviour is real .-> AGG["Aggregate / domain function"]
    SVC -. only at real swap points .-> PORT["Port → adapter<br/>(email · SMS · push · storage · payments · clock)"]
  end
  SVC --> PG[("PostgreSQL 18<br/>RLS · constraints · triggers")]
  API --> REDIS[("Redis<br/>throttling · BullMQ · cache")]
```

**Rule of thumb:** a request is **controller → service → Prisma**, inside one RLS transaction. Anything
more needs a reason you can write in one sentence.

## 2. Backend

### 2.1 Module layout (per context)

```text
apps/api/src/contexts/<context>/
  <context>.module.ts
  <context>.controller.ts        # one or a few controllers
  <context>.service.ts           # business rules + Prisma queries (split by sub-feature when large)
  domain/                        # ONLY when there are real rules: aggregates, pure functions, errors
  adapters/                      # ONLY when there is a real external system
  jobs/                          # BullMQ processors / crons, if any
  public-api.ts                  # what other contexts may import (kept)
  __tests__/
```

What goes away **by default**: `application/commands/*`, `application/queries/*`, `*.tokens.ts`,
`*-scope.ts`, `*-scope.factory.ts`, `domain/repositories/*` interfaces with one implementation,
`domain/entities/*` pass-through wrappers, `useFactory` wiring for classes that can be `@Injectable()`.

### 2.2 When to add a layer

| Add | Only when |
|---|---|
| Aggregate / domain class | It has state transitions or invariants worth unit-testing apart from the DB (lockout, tier standing, claim review, checkout) |
| Port + adapter | There are ≥2 implementations **today** (provider + fake for a vendor counts) or it crosses a process or network boundary |
| Separate read model / query service | Reads have a different shape or performance profile from writes (reporting) |
| Domain event | Another context must react; in-process plus the outbox for side effects that must survive a crash |
| A new `@kit/*` package | ≥2 apps consume it, or it will be published (D2) |
| Kafka / RabbitMQ | A second **service** must consume the events, and a Postgres read model or BullMQ won't do |

### 2.3 The CRUD golden path (replaces the catalog example)

A sketch of the target, not final code. The invariants from the current `BaseRepository` stay explicit.

```ts
@Injectable()
export class SampleCategoryService {
  public constructor(private readonly db: TenantTransactionService) {}

  /** Optimistic-locked update: one conditional statement, so a stale `version` can never overwrite a newer row. */
  public async update(actor: ActorContext, id: string, input: UpdateSampleCategoryInput): Promise<SampleCategory> {
    return this.db.runAs(CATALOG_WRITE_OPERATION, actor, async (tx) => {
      const { version, ...changes } = input;
      const { count } = await tx.sampleCategory.updateMany({
        where: { id, deletedAt: null, version },
        data: { ...changes, version: { increment: 1 }, updatedAt: nowEpochMs() },
      });
      if (count === 0) throw await missingOrStale(tx, id);   // 404 vs 409, same as today
      return toSampleCategory(await tx.sampleCategory.findUniqueOrThrow({ where: { id } }));
    });
  }
}
```

The list endpoint keeps using the shared list-query helpers (`fieldWhere`, `buildListOrder`,
`defineKeyset`), which enforce the sort/filter whitelist, as plain functions in `@kit/database` (or
`apps/api` after F8).

**Target for adding a CRUD resource:** contract in `@workspace/shared` → Prisma model + generated
migration + RLS table policy + seed → module/controller/service → admin list/detail/edit pages. That's about
**15–20 files, every one of which carries something real**, down from 53 today.

### 2.4 Transactions and RLS (unchanged guarantees, less wiring)

```mermaid
sequenceDiagram
  participant S as Service
  participant T as TenantTransactionService
  participant DB as PostgreSQL
  S->>T: run(actor, fn) / runAs(operation, actor, fn)
  T->>DB: BEGIN
  T->>DB: SET LOCAL ROLE app_runtime
  T->>DB: SET LOCAL app.tenant_id / user_id / system_operation
  T->>S: fn(tx) — Prisma transaction client
  S->>DB: queries (RLS filters every row)
  S->>T: domain events collected on tx
  T->>DB: outbox rows in the same transaction
  T->>DB: COMMIT
  T-->>S: after-commit publish
```

- `PrismaUnitOfWork` + `ScopeFactory` + per-context `*_UNIT_OF_WORK` tokens collapse into **one injectable**
  (`TenantTransactionService` with `run` / `runAs` plus the event collector). The in-transaction event drain
  and after-commit publish move into it unchanged.
- The system-operation registry, `RlsPool`, runtime role proof, generated RLS SQL and `security-doctor`
  stay **exactly** as they are.
- F14 (route-level `@PlatformOperation` duplicated in the service) is only changed if an RLS e2e run proves
  one of the two is redundant.

### 2.5 CQRS (D4)

Controllers call services. A complex use case keeps its own class (`LogInFlow`, `CheckoutSale`) and is
injected and called directly. The `@nestjs/cqrs` dependency is removed when the last bus call goes.
Domain events and the outbox stay; they don't need `@nestjs/cqrs`'s `EventBus` (the in-transaction
dispatcher already exists).

### 2.6 Authentication and authorization (unchanged behaviour)

| Concern | Owner | Change |
|---|---|---|
| Who is calling | identity guards (access cookie / bearer / API key), `RlsInterceptor` | none |
| Access/refresh tokens | `@kit/auth-session` codecs (HS256, Zod-validated claims), refresh-token guard, revocation verdict | moves into `apps/api` if D2 = fold; no behaviour change |
| May this actor do this | authorization kernel, `@RequirePermission`, explicit DENY | none |
| Which rows | RLS | none |
| Frontend show/hide | CASL built from `GET /auth/permissions` slugs | none; collapse the 3-hop ability helpers |
| Login | `LogInFlow` | **F9**: precompute the timing-equaliser hash once |

No permission lists in JWTs; `roleName` / `planName` stay on the authenticated-user context; no
refresh-token table is introduced.

## 3. Frontend

| Area | Target |
|---|---|
| Rendering | Server Components prefetch (keep `prefetch()` + `initialData`); `"use client"` only for interactive views |
| Server state | TanStack Query via the typed router (keep) |
| URL state | Table filters, sort and page in the URL (keep) |
| Client state | Zustand only for the 2 stores that are genuinely shared (keep) |
| Memoisation | React Compiler on in all three Next apps after reading the installed Next docs; remove manual `useCallback`/`useMemo` where it covers them, with **measured** profiler before/after on the heaviest tables (F11) |
| API packages | `@workspace/api-client` (absorbs `@kit/api-client` from `api-client-kit`) + `@workspace/client` (React hooks/providers) (F12) |
| List pages | Keep the data-agnostic `DataTable`; move repeated list-page glue (search draft, paging, bulk delete) into **one** hook only where ≥3 pages share it verbatim |

## 4. Packages (D2)

| Keep as packages (≥2 real consumers) | Fold into `apps/api/src` (one consumer) | Retire |
|---|---|---|
| `shared`, `ui`, `ui-native`, `ui-kit-logic`, `tokens`, `client`, `api-client`, `demo-accounts`, `docs-content`, `docs-renderer`, `config`, `oxlint-config`, `typescript-config`, `tooling`, `core` (if still shared after folding) | the 23 API-only kits plus kits used only by the API and by each other: identity/auth-session/password/mfa/passkeys/magic-link/social-sign-in → `contexts/identity`; outbox/jobs/logging/transaction-log/health/cache/rate-limit/idempotency → `platform/`; rls/database/tenancy → `platform/database`; notifications/email/sms/push/resend/twilio/fcm/apns → `contexts/notifications/adapters`; payment-gateway/billplz/chip/hitpay → `contexts/payments/adapters` (trimmed to the 8 port methods) | `effect` (F6), `faker` (F7, D5), `analytics-inbox` (F4, D3), `messaging` Kafka/RabbitMQ parts (F4, F5) |

If you choose to **publish** kits (D2 = publish), the right column of "fold" becomes "keep, but trim to what
the app uses". Unused vendor surface is still removed.

## 5. Infrastructure

| Keep | Remove |
|---|---|
| PostgreSQL, Redis, BullMQ, Mailpit (dev) | RabbitMQ (no traffic), Kafka + `analytics-consumer` (D3) |

`server-agent`, `load-runner` and `security-doctor` stay. `load-runner` must lose its `@kit/messaging`
dependency or keep a slim Redis-only import.

## 6. Testing

- Unit tests sit beside the code in `__tests__/` (unchanged rule).
- A service over Prisma is tested with the **real** database in the existing e2e/RLS suites, plus unit tests
  for pure domain logic. Tests that only assert that a handler forwarded to a port are deleted **with** the
  forwarding code. That is not weakening: the behaviour is still covered at the layer that owns it.
- The RLS hardening, tenancy, N+1 and authorization e2e suites are the safety net for every phase and must
  stay green unchanged.
- Coverage stays above the agreed threshold on all four metrics (D7).

## 7. The plan after the owner's decisions (2026-12-07)

This section replaces the first draft of the order, which still included the Kafka removal, payment-kit
trimming and package folding that D2 and D3 ruled out. The step-by-step checklist is
[implementation.md](./implementation.md).

### 7.1 What the answers changed

| # | Owner answer | Effect on the plan |
|---|---|---|
| D1 | Go migration is **KIV (on hold)**; assume it isn't happening | All NestJS steps (3–7) go ahead |
| D2 | Kits **will be published or split** | **Dropped:** folding kits into the API (F8), trimming payment kits and removing Effect (F6), merging the API-client packages (F12) |
| D3 | **Keep** the analytics consumer; the admin panel will show internal analytics from it | **Dropped:** removing Kafka (F4). Kafka, `analytics-consumer`, `analytics-inbox` and `AnalyticsEvent` stay. RabbitMQ is still removed. |
| D4 | Remove the command bus **everywhere, one context at a time** | Goes ahead (step 6) |
| D5 | `@faker-js/faker` | Goes ahead (step 9) |
| D6 | Drop the doc-comment template | Goes ahead (step 11) |
| D7 | **100%** coverage | Every step keeps 100% on all four metrics |

### 7.2 Everything that will be fixed or removed

| Step | Finding | What changes | Exact scope | Fix / Remove / Simplify | Waits on | Risk |
|---|---|---|---|---|---|---|
| 1 | F9 | Compute the login's dummy timing hash once, not per login; add a regression test | `identity/.../log-in/log-in.handler.ts` | **Fix** (bug: 2 bcrypt runs per login) | — | Low |
| 2 | F5 | Delete RabbitMQ | `@kit/messaging` RabbitMQ service and module, `RABBITMQ_URL` config, ops dependency probe, health indicator, `compose.yml` service and volume, env docs | **Remove** | — | Low |
| 3 | F1 + F2 | Rebuild catalog as the simple golden example: service → Prisma inside the RLS transaction | Delete 2 entities, 2 repository interfaces, 2 base-repository subclasses, catalog scope, scope factory, tokens, unit-of-work factory. Rewrite `adding-a-feature.md`. | **Simplify** | — | Low |
| 4 | F1 | Remove the 12-type-parameter `BaseRepository` engine, which nothing else uses. Keep the list-query helpers. | `@kit/database` `base.repository.ts`, engine parts of `list-page.ts` / `types.ts`, the API's `prisma-repository.ts` | **Remove** | 3 | Low |
| 5 | F2 | Merge `PrismaUnitOfWork` + `ScopeFactory` + per-context unit-of-work tokens into `TenantTransactionService.run` / `runAs`. RLS, outbox and event behaviour unchanged. | platform unit-of-work + 18 context modules | **Simplify** | 3 | Medium |
| 6 | F3 + F2 | Per context: controllers call services directly (no command bus); delete pass-through ports, adapters, tokens and `useFactory` wiring; keep aggregates with real rules | Table 7.3 | **Remove** bus / **simplify** wiring | 5 | Medium |
| 7 | F14 | Check whether catalog's duplicated `@PlatformOperation` + `runSystemOperation` is redundant; change **only** if the RLS e2e tests prove it | catalog controllers and services | **Investigate** | 3 | Medium |
| 8 | P2 perf | Tier settings: read the editor's name in the same query (2 queries → 1) | `prisma-tier-settings.store.ts` | **Fix** | — | Low |
| 9 | F7 | Replace `@kit/faker` with `@faker-js/faker` (fixed seed; fixed logins and the KL/Malacca merchant stay); delete `packages/faker`. **The owner re-runs seeds.** | `apps/api/prisma/seed/*`, `packages/faker` | **Replace** | — | Low–medium |
| 10 | F11 | React Compiler on in admin, merchant and web; measure re-renders before and after; remove manual memo where the compiler covers it | admin 1,730 / 389, merchant 244 / 72, web 47 / 20 (`useCallback` / `useMemo`) | **Simplify** | — | Low–medium |
| 11 | F10 | Remove the `How to use / Where to use / Design:` template; keep what + why comments | 3,018 `**Design:**` lines repo-wide, plus the rule that requires them | **Remove** | — | None |
| 12 | F13 | Rewrite the rules to the simpler defaults; new ADR superseding ADR 059 (CQRS) and the "ports everywhere" guidance | `rules/02`, `21`, `23`, `24`, `29`, `30`, `AGENTS.md`, new ADR | **Simplify** | 3–6 | Low |
| 13 | F15 | Record the Go migration as KIV. The plan file is generated from Notion, so the status changes in Notion, plus a note in `docs/history/` | `docs/architecture/go-migration-plan.md` (via Notion) | **Record** | — | None |

### 7.3 Step 6 per context (smallest first)

| Order | Context | Commands | Queries | Ports | Source files |
|---|---|---|---|---|---|
| 1 | saved-views | 0 | 0 | 0 | 7 |
| 2 | privacy | 1 | 1 | 0 | 16 |
| 3 | docs-publishing | 5 | 0 | 0 | 24 |
| 4 | reference-data | 0 | 0 | 3 | 24 |
| 5 | audit | 1 | 0 | 3 | 27 |
| 6 | payments | 1 | 0 | 3 | 28 |
| 7 | tiers | 2 | 1 | 4 | 39 |
| 8 | reporting | 0 | 4 | 8 | 45 |
| 9 | referrals | 3 | 1 | 9 | 48 |
| 10 | feature-flags | 0 | 0 | 5 | 52 |
| 11 | files | 8 | 2 | 8 | 66 |
| 12 | claims | 9 | 0 | 3 | 74 |
| 13 | webhooks | 9 | 3 | 9 | 74 |
| 14 | pos | 9 | 6 | 5 | 84 |
| 15 | kanban | 15 | 3 | 4 | 86 |
| 16 | operations | 5 | 0 | 10 | 91 |
| 17 | rewards | 8 | 6 | 4 | 99 |
| 18 | integrations-github | 11 | 12 | 9 | 115 |
| 19 | notifications | 8 | 0 | 17 | 152 |
| 20 | authorization | 25 | 3 | 15 | 173 |
| 21 | tenancy | 33 | 8 | 20 | 200 |
| 22 | identity | 48 | 6 | 25 | 271 |
| | **Total** | **201** (+1 in platform) | **56** | **184** | |

Ports that stay: real vendor boundaries (email, SMS, push, storage, payments), the clock, and each context's
`public-api.ts`.

### 7.4 What stays, including the owner's decisions

| Kept | Why |
|---|---|
| Kafka, `analytics-consumer`, `analytics-inbox`, `AnalyticsEvent` | **D3**: they will feed an internal admin analytics view (a separate feature, not part of this work) |
| All `@kit/*` packages with their full APIs, including Effect and the payment providers | **D2**: they will be published or split into their own repo |
| RLS, generated SQL, system-operation registry, `security-doctor` | Tenant isolation |
| Authorization kernel, explicit DENY, CASL used only to show or hide UI | No duplicated permission checks were found |
| Outbox, BullMQ, Redis | Real jobs |
| Aggregates with real rules (`UserAccount`, tier standing, claims, POS) | Genuine business logic |

### 7.5 How the work is checked

Each step ends with scoped checks for the workspaces it touched (lint, typecheck, unit tests, and the
relevant API e2e suites). The full gate (`format`, `lint`, `typecheck`, `test`, `test:e2e`, `ci:local`) runs
once, after the last step. Afterwards this folder gets `CHANGES.md`, `REMOVED-COMPLEXITY.md`,
`RETAINED-COMPLEXITY.md` and `VERIFICATION.md`, with measured before/after numbers only.
