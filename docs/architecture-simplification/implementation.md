---
title: Simplification implementation checklist
description: The step-by-step checklist (2026-12-07) for the approved architecture simplification — 13 steps, each with its scope, tasks, tests, checks and done criteria. Nothing is started until the owner says go.
order: 242
author: Platform Team
category: Architecture
date: 1796601600000
lastUpdated: 1796601600000
editedAt: 1796601600000
coverImage: /images/covers/architecture-simplification/implementation.webp
tags:
  - architecture
  - simplification
  - plan
---

**Status (2026-12-08): in progress.** The owner said "go" on 2026-12-08 and added two things: fix the CI jobs that
fail on GitHub (step 0 below), and strict OOP / SOLID with detailed doc comments on every function, which
**reverses D6 and cancels step 11**. Progress is logged in `docs/history/PROGRESS-2026-12-08.md`.

Why each step exists is in [AUDIT.md](./AUDIT.md); the target shape and the decisions are in
[PROPOSED-ARCHITECTURE.md §7](./PROPOSED-ARCHITECTURE.md). This file is the working checklist: every step is
ticked here as it finishes, and logged in `docs/history/PROGRESS-<date>.md`.

## 0. Ground rules for every step

| Rule | What it means here |
|---|---|
| Behaviour stays the same | Same routes, status codes, response bodies, error codes, audit rows and RLS results, unless a step says otherwise (steps 1 and 8 are fixes) |
| Security stays the same | RLS, the system-operation registry, generated RLS SQL, authorization and tenant context are not weakened. Generated SQL is never hand-edited. |
| 100% coverage | All four metrics (statements, branches, functions, lines) stay at 100% in every workspace touched (D7) |
| Tests move with code | A test that only proves a deleted forwarding layer forwarded is deleted **with** that layer; the behaviour stays covered where it now lives. No test is skipped or weakened. |
| Doc comments | New or changed functions get a detailed comment: what it does, why, how and where to use it, and which OOP / SOLID principle it follows (owner, 2026-12-08; D6 reversed) |
| No commits | Everything stays uncommitted for review |
| Database | No schema change or migration is expected in any step. If one turns out to be needed, it's generated with `db:migrate:create`, and the owner runs it. The owner runs seeds (step 9). |
| Checks | Scoped checks after each step; the full six-command gate runs once, after step 13 |

### Scoped check commands

| Touched | Commands |
|---|---|
| `apps/api` | `pnpm --filter @workspace/api lint`, `typecheck`, `test`, plus `test:e2e`, `test:e2e:rls` and `test:e2e:tenancy` when a step touches transactions, RLS or authorization |
| A package | `pnpm --filter <package> lint`, `typecheck`, `test` |
| A Next app | `pnpm --filter <app> lint`, `typecheck`, `test` |
| Final gate | `pnpm run format`, `lint`, `typecheck`, `test`, `test:e2e`, `ci:local` (run `showcase:generate` after `format`) |

## 1. Overview

| Step | Name | Finding | Kind | Waits on | Risk | Status |
|---|---|---|---|---|---|---|
| 0 | CI jobs that fail on GitHub: seed time budget, client coverage race, web-apps shard timeout | owner, 2026-12-08 | Fix | — | Low | 🟡 fixed; `ci:local` 35/35 green; GitHub NOT VERIFIED until a new commit runs |
| 1 | Login hashes once | F9 | Fix | — | Low | ✅ |
| 2 | Remove RabbitMQ | F5 | Remove | — | Low | ✅ (migration generated; owner runs it) |
| 3 | Catalog becomes the simple golden example | F1, F2 | Simplify | — | Low | ✅ (port + Prisma adapter: the layer lint is kept, see progress log) |
| 4 | Remove the generic repository engine | F1 | Remove | 3 | Low | ✅ |
| 5 | One transaction helper instead of unit-of-work wiring | F2 | Simplify | 3 | Medium | 🟡 `PlatformTransactions` added and used by the catalog; other contexts move during step 6 |
| 6 | No command bus; plain services, context by context (22 sub-steps) | F3, F2 | Remove / simplify | 5 | Medium | 🟡 3 of 23 sub-steps (6.1, 6.2, 6.5); the bus-free `SystemCommandDispatcher.run` is in place for the rest |
| 7 | Check the duplicated operation declaration | F14 | Investigate | 3 | Medium | ✅ both kept, reason recorded (route = audit entry + request scope; service = explicit transaction outside HTTP) |
| 8 | Tier settings in one query | P2 perf | Fix | — | Low | ⏸ not changed: `updatedBy` has no relation to `User`; adding one needs a migration (reported, as agreed) |
| 9 | `@faker-js/faker` for seeds | F7 | Replace | — | Low–medium | ✅ already done in an earlier round (`@kit/faker` retired; only historical comments name it) |
| 10 | React Compiler on the Next apps, measured | F11 | Simplify | — | Low–medium | ⬜ |
| 11 | ~~Drop the doc-comment template~~ | F10 | — | — | — | ❌ cancelled (owner, 2026-12-08: detailed OOP / SOLID doc comments wanted) |
| 12 | Rules and ADRs describe the simpler defaults | F13 | Simplify | 3–6 | Low | ⬜ |
| 13 | Record the Go migration as KIV | F15 | Record | — | None | ✅ `docs/history/GO-MIGRATION-KIV-2026-12-07.md`; the Notion status line is the owner's |
| — | Final gate and the four closing documents | — | Verify | 1–13 | — | ⬜ |

## 2. Steps in detail

### Step 1: login hashes once (F9)

| Item | Detail |
|---|---|
| Problem | `LogInHandler` calls `crypto.hash(TIMING_EQUALIZER_PASSWORD)` on every login, then `compare`: two bcrypt-12 runs (~0.25 s CPU each) per attempt |
| Change | Hash the dummy password once (lazily, memoised, shared by concurrent first callers) and `compare` against it. An unknown email must still cost the same time as a wrong password. |
| Files | `apps/api/src/contexts/identity/application/commands/log-in/log-in.handler.ts` (and wherever the memoised hash lives) |
| Tests | Regression: N logins call `hash` at most once. Existing: an unknown email still runs one `compare`; lockout and invalid-credential paths unchanged. |
| Checks | API lint, typecheck, test; `test:e2e` (auth flows) |
| Done when | One bcrypt operation per login attempt; all login tests green |

### Step 2: remove RabbitMQ (F5)

| Item | Detail |
|---|---|
| Problem | `RabbitMqService` only reports `isEnabled()` and logs "no API consumers wired yet"; nothing publishes or consumes |
| Change | Delete the RabbitMQ service, module and registration from `@kit/messaging`; remove `RABBITMQ_URL` from API config and env docs; remove the ops dependency probe and health indicator entry; remove the `rabbitmq` service and volume from `compose.yml`; remove the placeholder note in docs and ADRs |
| Files | `packages/messaging/src/nest/rabbitmq/*`, `packages/messaging/src/nest/{index,messaging-options}.ts`, `apps/api/src/config/api-config/*`, `apps/api/src/platform/infrastructure/messaging/app-messaging.config.ts`, `apps/api/src/platform/presentation/http/health/module-health-indicators.provider.ts`, `apps/api/src/contexts/operations/**` (probe, controller, wiring), `packages/tooling/src/{api-ci-env,dev-timing}/*`, `compose.yml`, docs |
| Note | The ops dependency enum may list `RABBITMQ`. If it is a Prisma enum, removing the value is a schema change: generated migration, and the owner runs it. |
| Tests | Remove RabbitMQ-only tests; health and ops-probe tests updated to the remaining dependencies |
| Checks | `@kit/messaging`, `@workspace/tooling` and API: lint, typecheck, test; `test:e2e` |
| Done when | `rg -i rabbit` finds only history and changelog text |

### Step 3: catalog becomes the simple golden example (F1, F2)

| Item | Detail |
|---|---|
| Problem | 23 files and 5 extra concepts (entity wrapper, repository interface, base-repository subclass with ~20 callbacks, scope, scope factory) for two CRUD tables |
| Change | `SampleCategoryService` and `ProductService` call Prisma inside the RLS transaction. Keep explicit: optimistic lock (`updateMany where {id, deletedAt:null, version}` → 404 vs 409), soft delete, cascade soft delete and restore of products, bulk create and delete in one transaction, list whitelist via the list-query helpers, product-image file binding events. |
| Delete | `domain/entities/*` (2), `domain/repositories/*` (2), `infrastructure/persistence/prisma-{product,sample-category}.repository.ts`, `catalog-scope.ts`, `catalog-scope.factory.ts`, the `CATALOG_UNIT_OF_WORK` token and its `useFactory` |
| Keep | Controllers (unchanged routes and decorators), `public-api.ts`, file-registration and image-binding behaviour |
| Docs | Rewrite `docs/technical/adding-a-feature.md` around this example; count the files a new CRUD resource needs (target 15–20, all of them carrying something real) |
| Tests | Unit tests rewritten against the services; existing catalog e2e, RLS and N+1 suites unchanged and green |
| Checks | API lint, typecheck, test; `test:e2e`, `test:e2e:rls` |
| Done when | Catalog has no repository interface, entity wrapper, scope or factory; same API behaviour |

### Step 4: remove the generic repository engine (F1)

| Item | Detail |
|---|---|
| Change | Delete `BaseRepository` and its engine-only types from `@kit/database`, and `apps/api/src/platform/infrastructure/persistence/prisma-repository.ts`. Keep the list-query helpers (`fieldWhere`, `buildListOrder`, `defineKeyset`, Prisma filter translators, list paging) as plain functions. |
| Precondition | `rg "BaseRepository"` finds no consumer after step 3 |
| Kit note | `@kit/database` stays a publishable package (D2); its README and exports are updated to match |
| Tests | Engine tests removed with it; list-helper tests stay at 100% |
| Checks | `@kit/database` and API: lint, typecheck, test |
| Done when | No `BaseRepository` anywhere |

### Step 5: one transaction helper instead of unit-of-work wiring (F2)

| Item | Detail |
|---|---|
| Problem | `PrismaUnitOfWork` + `ScopeFactory` + a `*_UNIT_OF_WORK` token and `useFactory` in 18 context modules, all to open one RLS transaction |
| Change | `TenantTransactionService` gains `run(actor, fn)` and `runAs(operation, actor, fn)`. Each takes over unchanged: the RLS scope, the in-transaction event collector and drain, outbox writes, and the after-commit publish. Contexts migrate to it during step 6; the old classes are deleted once nothing uses them. |
| Files | `apps/api/src/platform/infrastructure/unit-of-work/*`, `apps/api/src/prisma/tenant-transaction.service.ts`, `@kit/core` (`ScopeFactory` stays in the kit if publishable consumers need it, otherwise removed) |
| Tests | Event drain order, after-commit publish, and rollback-discards-events tests ported to the new helper |
| Checks | API lint, typecheck, test; `test:e2e`, `test:e2e:rls`, `test:e2e:tenancy` |
| Done when | No `*_UNIT_OF_WORK` tokens or scope factories remain |

### Step 6: no command bus; plain services, context by context (F3, F2)

Per context: controllers inject the service and call it; command and query classes, handlers and the
`CommandBus` / `QueryBus` calls are removed. Complex use cases (login, checkout, claim review…) stay as their
own injectable class, called directly. Pass-through ports and adapters, their tokens and `useFactory` blocks
go. Ports stay only at vendor boundaries (email, SMS, push, storage, payments), the clock and `public-api.ts`.
Aggregates with real rules stay. Each sub-step runs the API checks plus the e2e suites that cover that
context.

| Sub-step | Context | Commands | Queries | Ports | Source files | Status |
|---|---|---|---|---|---|---|
| 6.1 | saved-views | 0 | 0 | 0 | 7 | ✅ nothing to move (no bus) |
| 6.2 | privacy | 1 | 1 | 0 | 16 | ✅ query + 2 handlers → `PersonalDataExportService`; cron calls the service through `SystemCommandDispatcher.run` |
| 6.3 | docs-publishing | 5 | 0 | 0 | 24 | ⬜ |
| 6.4 | reference-data | 0 | 0 | 3 | 24 | ⬜ |
| 6.5 | audit | 1 | 0 | 3 | 27 | ✅ handler → `AuditRetentionService` |
| 6.6 | payments | 1 | 0 | 3 | 28 | ⬜ |
| 6.7 | tiers | 2 | 1 | 4 | 39 | ⬜ |
| 6.8 | reporting | 0 | 4 | 8 | 45 | ⬜ |
| 6.9 | referrals | 3 | 1 | 9 | 48 | ⬜ |
| 6.10 | feature-flags | 0 | 0 | 5 | 52 | ⬜ |
| 6.11 | files | 8 | 2 | 8 | 66 | ⬜ |
| 6.12 | claims | 9 | 0 | 3 | 74 | ⬜ |
| 6.13 | webhooks | 9 | 3 | 9 | 74 | ⬜ |
| 6.14 | pos | 9 | 6 | 5 | 84 | ⬜ |
| 6.15 | kanban | 15 | 3 | 4 | 86 | ⬜ |
| 6.16 | operations | 5 | 0 | 10 | 91 | ⬜ |
| 6.17 | rewards | 8 | 6 | 4 | 99 | ⬜ |
| 6.18 | integrations-github | 11 | 12 | 9 | 115 | ⬜ |
| 6.19 | notifications | 8 | 0 | 17 | 152 | ⬜ |
| 6.20 | authorization | 25 | 3 | 15 | 173 | ⬜ |
| 6.21 | tenancy | 33 | 8 | 20 | 200 | ⬜ |
| 6.22 | identity | 48 | 6 | 25 | 271 | ⬜ |
| 6.23 | platform (1 command) and removing the `@nestjs/cqrs` dependency | 1 | — | — | — | ⬜ |
| | **Total** | **202** | **56** | **184** | | |

Done when: no `@CommandHandler`, `@QueryHandler`, `CommandBus` or `QueryBus` remains, and `@nestjs/cqrs` is
gone from `apps/api/package.json`. The before/after file count per context is logged in the progress note.

### Step 7: check the duplicated operation declaration (F14)

| Item | Detail |
|---|---|
| Question | Catalog routes declare `@PlatformOperation(CATALOG_*_OPERATION)`, and the service runs the same operation again. Is the route-level request scope still needed when the service opens its own transaction? |
| Method | Trace which queries run under the request scope vs the service transaction; run `test:e2e:rls` with each variant |
| Outcome | Change **only** if the RLS e2e results prove one declaration is redundant; otherwise document why both exist |
| Done when | Either one declaration per operation, or a written reason for two |

### Step 8: tier settings in one query

| Item | Detail |
|---|---|
| Change | `PrismaTierSettingsStore.settings` reads the editor's `fullName` in the same query instead of a second `findFirst` |
| Note | This needs `updatedBy` to have a Prisma relation to `User`. If the relation doesn't exist and adding it would need a migration, I don't make the change: I report it back to you instead. |
| Tests | Existing tier settings tests plus a statement-count assertion |
| Done when | One query for the settings read |

### Step 9: `@faker-js/faker` for seeds (F7, D5)

| Item | Detail |
|---|---|
| Change | Seeds use `@faker-js/faker` with a fixed seed. The fixed logins and the KL/Malacca merchant stay explicit fixtures. e2e tests stay independent of seed data. |
| Delete | `packages/faker` and its references (`apps/api/package.json`, docs) |
| Rules kept | Every table, nullable column and enum value is still seeded (`db:check-seed-coverage`); the real GitHub link in the dev DB is never overwritten |
| Owner action | Re-run the seeds (`db:seed`). I don't run them on the dev DB. |
| Checks | API lint, typecheck, test; seed unit tests; seed coverage on a throwaway DB |
| Done when | No `@kit/faker` import remains; seed coverage passes |

### Step 10: React Compiler on the Next apps, measured (F11)

| Item | Detail |
|---|---|
| First | Read the installed Next.js docs (`node_modules/next/dist/docs/`) for the React Compiler setting of this version |
| Measure before | React Profiler render counts and commit times on 3 heavy pages (admin catalog products, admin audit log, merchant rewards list) |
| Change | Enable the compiler in `apps/admin`, `apps/merchant`, `apps/web`; remove manual `useCallback`/`useMemo` where the compiler covers them, app by app (web → merchant → admin) |
| Measure after | Same pages and interactions; any regression is fixed or the memo is kept with a comment saying why |
| Counts before | admin 1,730 / 389, merchant 244 / 72, web 47 / 20 (`useCallback` / `useMemo`) |
| Checks | Each app: lint, typecheck, test, `test:browser` (admin) |
| Done when | Compiler on; before/after counts and profiler numbers logged |

### Step 11: drop the doc-comment template (F10, D6)

| Item | Detail |
|---|---|
| Change | Remove `**How to use:**`, `**Where to use:**` and `**Design:**` lines repo-wide (3,018 `**Design:**` lines). Keep the sentences that explain what or why. A comment left empty goes; a function whose purpose isn't obvious keeps a real one-line explanation. |
| Rule | Update the rule that requires the template (`rules/21-oop-and-solid-principles.md` and wherever else it's stated) |
| Method | Edited per file, so the diff reads in review (no `sed` over the tree) |
| Checks | Lint, typecheck and format for every touched workspace |
| Done when | `rg "\*\*Design:\*\*"` returns nothing |

### Step 12: rules and ADRs describe the simpler defaults (F13)

| Item | Detail |
|---|---|
| Change | Rewrite `rules/02-backend-nestjs.md`, `21-oop-and-solid-principles.md`, `23-quick-reference-decision-trees.md`, `24-golden-reference-implementations.md`, `29-domain-driven-design.md`, `30-cqrs.md` and `AGENTS.md` to: controller → service → Prisma in the RLS transaction by default; add a layer only per the "when to add a layer" table |
| ADRs | New ADR superseding ADR 059 (CQRS) and the "ports everywhere" guidance; mark the superseded ADRs |
| Docs | `docs/technical/architecture.md`, `adding-a-feature.md`, and the messaging docs (RabbitMQ gone) |
| Done when | No rule tells a contributor to add a bus, entity wrapper, repository interface or scope factory by default |

### Step 13: record the Go migration as KIV (F15, D1)

| Item | Detail |
|---|---|
| Change | `docs/architecture/go-migration-plan.md` is generated from Notion, so its status line is changed **in Notion by the owner** (I don't touch live Notion). Locally: a dated note in `docs/history/` saying the migration is KIV as of 2026-12-07. |
| Done when | The note exists; the owner has updated Notion |

## 3. Closing

| Item | Detail |
|---|---|
| Final gate | `pnpm run format` → `showcase:generate` → `lint` → `typecheck` → `test` → `test:e2e` → `ci:local` (with the owner's dev servers running: `--skip-e2e`, then `--e2e-only`) |
| Documents | `CHANGES.md`, `REMOVED-COMPLEXITY.md`, `RETAINED-COMPLEXITY.md`, `VERIFICATION.md` in this folder: measured numbers only |
| Progress log | `docs/history/PROGRESS-<date>.md` |
| Before → after to report | packages, API source files and lines, command/query classes, ports, DI tokens, `useFactory` providers, files a new CRUD resource needs, login CPU per attempt, local containers, `**Design:**` lines |

## 4. Not in this programme

| Item | Why |
|---|---|
| Removing Kafka, `analytics-consumer`, `analytics-inbox`, `AnalyticsEvent` | D3: kept for the internal admin analytics view |
| Building the admin analytics view | A separate feature |
| Folding kits into the API, trimming payment kits, removing Effect, merging API-client packages | D2: kits will be published or split |
| Changing RLS policies, the system-operation registry or the authorization model | Security boundary; out of scope |
