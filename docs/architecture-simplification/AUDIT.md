---
title: Architecture simplification audit
description: A measured audit (2026-12-07) of where the NestJS + Next.js + Expo starter kit is more complicated than its problems require, what each layer costs, and what should be removed, simplified or kept. Audit only; no application code was changed.
order: 240
author: Platform Team
category: Architecture
date: 1796601600000
lastUpdated: 1796601600000
editedAt: 1796601600000
coverImage: /images/covers/architecture-simplification/AUDIT.webp
tags:
  - architecture
  - simplification
  - audit
  - plan
---

**Status (2026-12-07): audit only. No application code has been changed.** The proposed target is in
[PROPOSED-ARCHITECTURE.md](./PROPOSED-ARCHITECTURE.md). Nothing in Phase 4 starts until the owner has
reviewed both documents and answered the open decisions in section 9.

Every number below was measured in the working tree on 2026-12-07, with the commands summarised in
section 10. Test files (`__tests__/`) are excluded unless a row says otherwise.

---

## 1. The verdict

The repository's **security core is sound and worth its weight**: row-level security generated from code,
a fail-closed tenant context, an allowlist of named RLS-bypass operations, the transactional outbox,
optimistic locking, and a frontend that only *projects* backend permissions. I found **no P0**
(security or data-integrity defect) on the paths I traced (section 3).

Around that core, the codebase has grown **several layers of ceremony that do not protect any invariant**:

| Symptom | Measured |
|---|---|
| Workspaces | 10 apps + **67 packages** |
| `@kit/*` packages whose **only** consumer is `apps/api` | **23** (another 25 are used only by the API and by other kits) |
| API source (non-test) | 2,099 files, ~130,000 lines |
| CQRS commands / queries / bus dispatches | 202 / 56 / 247 |
| Port interfaces (`*.port.ts`) | 184 |
| DI `Symbol(...)` tokens / `@Inject(...)` / `useFactory` providers | 275 / 1,227 / 202 |
| A 12-type-parameter generic `BaseRepository` | **2 subclasses**, both the demo catalog |
| Kafka pipeline (outbox → Kafka → analytics-consumer → `AnalyticsEvent`) | **nothing reads `AnalyticsEvent`** |
| RabbitMQ | a placeholder service that only logs "no consumers wired yet" |
| Payment kits (Billplz, CHIP, HitPay) | ~156 public methods, ~4,000 lines; the app calls **8** port methods |
| `**Design:**` boilerplate doc lines | 3,018 |
| Admin app `useCallback` / `useMemo` (no React Compiler on web) | 1,730 / 389 |
| Agent rules / ADRs / docs pages | 14,368 lines / 102 ADRs / 289 pages |
| Non-test files that mention the demo **sample-category CRUD** | **53** |

**Your benchmark fails.** A new developer adding one CRUD resource today follows the sample-category
example across 53 files: entity, repository interface, Prisma repository with ~20 strategy callbacks, scope,
scope factory, tokens, unit-of-work factory provider, application service, controller, module, contracts,
system-operation registry, RLS policy, seed, seed coverage, five admin routes, view, editor, form, URL
state, navigation, page authorization and route-coverage lists. Several of those are genuinely needed
(contracts, RLS, seed, pages). About a third of them exist only to satisfy patterns.

**Root cause, stated plainly:** the codebase applied DDD, CQRS, ports-and-adapters and "maximally reusable
kits" **uniformly**, by convention, instead of **where a problem demanded them**. Several of those
conventions came from decisions I recorded with you (DDD+CQRS migration 2026-10-17, the kit extraction
rounds 2026-12-03/04). You asked me to challenge them, and this audit does.

---

## 2. Current architecture overview

```mermaid
flowchart TB
  subgraph Clients
    WEB[apps/web Next.js]:::app
    ADM[apps/admin Next.js]:::app
    MER[apps/merchant Next.js]:::app
    MOB[apps/mobile Expo]:::app
  end
  subgraph ClientPkgs[client packages]
    CL["@workspace/client<br/>(hooks, providers, server caller)"]
    AC["@workspace/api-client<br/>(router-from-contract)"]
    ACK["@kit/api-client<br/>(folder: api-client-kit)"]
    SH["@workspace/shared<br/>(Zod contracts, CASL types)"]
  end
  subgraph API[apps/api NestJS, 22 contexts]
    CTRL[Controller] --> BUS[CommandBus / QueryBus]
    BUS --> H[Handler]
    H --> SVC[Application service]
    SVC --> UOW[UnitOfWork + ScopeFactory]
    UOW --> REPO[Repository port → Prisma repository]
  end
  subgraph Infra
    PG[(PostgreSQL + RLS)]
    R[(Redis)]
    K[(Kafka)]
    RMQ[(RabbitMQ)]
  end
  WEB & ADM & MER --> CL --> AC --> ACK
  MOB --> AC
  CL & AC --> SH
  ACK -->|HTTP| CTRL
  REPO --> PG
  API -->|BullMQ, throttling, cache| R
  API -->|outbox relay| K --> AN[apps/analytics-consumer] --> PG
  API -.->|placeholder, no traffic| RMQ
  classDef app fill:#1e293b,color:#fff
```

### 2.1 Traced flow: a CRUD request (sample category, `PATCH /sample-category/:id`)

| Step | File | What it does | Needed? |
|---|---|---|---|
| 1 | `platform/presentation/http/interceptors/rls.interceptor.ts` | Resolves the principal and binds the request's RLS context | **Yes**: security |
| 2 | `authorization.guard.ts` + `@RequirePermission("UPDATE","SAMPLE_CATEGORY")` | Permission check | **Yes** |
| 3 | `@PlatformOperation(CATALOG_WRITE_OPERATION)` on the route | Names the RLS-bypass operation for the request | Yes (but see F14) |
| 4 | `sample-category.controller.ts` | Zod-validates the body, calls the service | Yes |
| 5 | `sample-category.application-service.ts` | `unitOfWork.runSystemOperation(CATALOG_WRITE_OPERATION, …)` **again** | Transaction yes; the second declaration of the operation is duplication |
| 6 | `catalog.module.ts` `useFactory` | Builds `PrismaUnitOfWork(transactions, new CatalogScopeFactory(), dispatcher, publisher)` | Wiring ceremony |
| 7 | `catalog-scope.factory.ts` | Builds `{ products, sampleCategories, events }` per transaction | Ceremony |
| 8 | `SampleCategoryEntity.rehydrate(row)` | Wraps the record; exposes `id`, `version`, `toRecord()` | **No**: a pass-through with no behaviour |
| 9 | `prisma-sample-category.repository.ts` (188 lines) | A `RepositoryPorts` object with ~20 callbacks fed into `PrismaBaseRepository` | **No**: a generic engine for 2 tables |
| 10 | `@kit/database` `BaseRepository` (327 lines + 341-line `list-page`) | Executes `updateMany where {id, deletedAt:null, version}` | The **invariant** (race-safe conditional write) is needed; the engine is not |
| 11 | PostgreSQL | RLS policies, triggers, constraints | **Yes** |

The **invariants** in this path are: authorization, RLS scope, optimistic lock on `version`, soft delete,
cascade soft delete of products, audit. All of them fit in a ~60-line service that calls Prisma inside the
RLS transaction. Steps 6–9 add ~450 lines and 5 concepts without adding a guarantee.

### 2.2 Traced flow: login (`POST /auth/login`)

`AuthController` → `CommandBus` → `LogInHandler` (`identity/application/commands/log-in/log-in.handler.ts`) →
`UnitOfWork.runSystemOperation(ACCOUNT_LOOKUP_OPERATION)` → `UserAccount` aggregate
(`evaluatePasswordSignIn`: lockout state machine) → `CredentialCryptoPort` (bcrypt) → lockout counter in one
atomic statement → `LoginVerificationGate` / `SecondFactorChallenge` → token issue → cookies via
`SetAuthCookiesInterceptor`.

The domain logic here is **real** (timing equalisation, lockout, new-device verification, MFA, admin-panel
gate). The aggregate earns its place. The bus between the controller and the handler does not. And the path
has a **performance defect** (F9).

### 2.3 Traced flow: authorization and tenancy

```mermaid
sequenceDiagram
  participant C as Client
  participant I as RlsInterceptor
  participant G as AuthorizationGuard + kernel
  participant S as Service
  participant T as TenantTransactionService
  participant DB as PostgreSQL (RLS)
  C->>I: request + access cookie / bearer / API key
  I->>I: resolve principal → RLS context (user, tenant, or named system operation)
  I->>G: next
  G->>G: @RequirePermission → RBAC grants, explicit DENY, record ACL, tenant membership
  G->>S: allowed
  S->>T: run(actor) or runSystemOperation(op)
  T->>DB: BEGIN, SET LOCAL app.* (role, tenant, user, op), queries, COMMIT
  DB-->>S: rows filtered by policy
```

Three layers, three different questions, all needed: **who** (identity guards), **may this actor do this
action** (kernel), **which rows can this transaction touch** (RLS). The frontend CASL ability
(`packages/shared/src/authorization/ability.ts`) builds unconditional rules from the capability slugs the API
returns. It is a **projection, not a second policy engine**. I found **no duplicated permission
evaluation** between backend, frontend and database. That was one of your suspicions, and it does not hold.

### 2.4 Traced flow: frontend data

`app/(panel)/catalog/categories/page.tsx` (Server Component) → `createAdminServerCaller().sampleCategory.list.query()` →
`prefetch()` → `<SampleCategoryView initialPage>` (client) → `api.sampleCategory.list.useQuery(…, initialData)` →
`@workspace/api-client` router → `@kit/api-client` transport (refresh single-flight, breaker) → API.

The **shape is right**: server prefetch, TanStack Query for server state, URL for table state, CASL only for
show/hide. The costs are in volume: `sample-category-view.tsx` is 390 lines with 8+ `useCallback`s for a
list page, and the HTTP client is split across 3 packages (F12).

---

## 3. Findings

Priority: **P0** security/correctness/data integrity · **P1** significant complexity or a real defect ·
**P2** moderate maintainability · **P3** minor. Decision: **Remove**, **Simplify**, **Retain**.

### P0

None found on the traced paths. This is **not a guarantee** that none exist. I read the request, auth,
RLS, repository and outbox paths in depth and sampled the rest. The separate pre-launch audit in `audit/`
(2026-12-05) covers security in more depth.

### P1

| # | Location | Existing implementation | Problem | Proposed solution | Risk | Expected benefit | Decision |
|---|---|---|---|---|---|---|---|
| F1 | `packages/database/src/persistence/*` (`BaseRepository`, `list-page`, `types`), `apps/api/src/platform/infrastructure/persistence/prisma-repository.ts` | Abstract `BaseRepository<12 type params>` driven by a ~20-callback `RepositoryPorts` strategy object (Template Method + Strategy) | **2 subclasses in the whole repo, both the demo catalog.** Every other context (34 domain repositories, 146 `prisma-*` files) writes Prisma directly. The pattern new developers copy is the one nobody else uses. | Catalog services call Prisma inside the RLS transaction. The race-safe conditional `updateMany` and the cascade become ~10 explicit lines each. Keep the list-query helpers (`fieldWhere`, `buildListOrder`, `defineKeyset`, filter translators) as plain functions, because they enforce the sort/filter whitelist. | Low. 2 repositories, covered by unit and e2e tests. | ~700 lines and the hardest generic type in the repo go away; the golden example becomes readable. | **Remove** engine, **retain** list helpers |
| F2 | Every context: `domain/entities`, `domain/repositories`, `application/ports`, `*-scope.ts`, `*-scope.factory.ts`, `*.tokens.ts`, module `useFactory` blocks | Port + adapter + token + factory for nearly every collaborator | Many ports have one implementation and wrap one call. Example: `TiersAvailabilityPort` → `TiersAvailabilityAdapter` → `flags.isOn("customer-tiers")`; `TierSettingsService` forwards to `TierSettingsStore`; `SampleCategoryEntity` forwards its record. 202 hand-written `useFactory` providers do what `@Injectable()` does for free. | Keep a port **only** where an implementation is genuinely swapped: external vendors (email, SMS, push, storage, payments), clock, and a context's public API to other contexts. Elsewhere, an `@Injectable()` service that uses Prisma through the RLS transaction. Delete pass-through entities; keep aggregates with behaviour (`UserAccount`, `CustomerTierStanding`, claims, POS). | Medium. Broad but mechanical; done context by context. | Fewer files per feature, Nest DI instead of a parallel hand-wired one, ctrl-click navigation works. | **Simplify** |
| F3 | `@nestjs/cqrs` across 22 contexts | 202 commands + 56 queries, each a folder with a command class and a handler; 247 `bus.execute` sites | The bus is a run-time lookup between a controller and a single known handler. It hides the call graph (no go-to-definition), adds two files per use case, and buys nothing: no handler is swapped, queued or replayed. Many handlers are under 30 lines (`EvaluateCustomerTierHandler`: 24). | Controllers call service methods directly. A **complex** workflow (login, checkout, claim review) stays its own class or file. The class just isn't dispatched through a bus. Keep domain events and the outbox (F17). | Medium. Behaviour-neutral, but it touches many tests. | −~500 files; a request becomes one readable chain. | **Remove the bus**, **retain** use-case classes where logic is real |
| F4 | `compose.yml` (kafka), `@kit/messaging/kafka`, `KafkaProducerService`, outbox Kafka relay, `apps/analytics-consumer`, `@workspace/analytics-inbox`, `AnalyticsEvent` + `InboxDeadLetter` tables, their RLS role `analytics_consumer` | Outbox rows are relayed to Kafka; a separate worker consumes them, dedupes via an inbox, and writes `AnalyticsEvent` | **Nothing reads `AnalyticsEvent`.** The only references are the consumer, the inbox package, RLS/grant files, seeds and one RLS e2e test. Merchant analytics come from the `reporting` context over transactional tables. A broker, a worker process, two tables, a DB role and a dead-letter store exist to fill a table no screen shows. | Remove the Kafka route, the consumer app, the inbox package and both tables (generated migration). Keep the transactional outbox for its email relay. If a real analytics need appears, start from a Postgres read model or `LISTEN/NOTIFY`, and add Kafka only when cross-service fan-out is real. | Medium. A migration plus removing an app; `load-runner` also imports `@kit/messaging`. | One fewer stateful service to run, secure and upgrade; faster `pnpm dev`; a smaller CI matrix. | **Remove** (pending decision D3) |
| F5 | `@kit/messaging/nest/rabbitmq/*`, `compose.yml` rabbitmq, `RABBITMQ_URL` config, ops dependency probe, health indicator | `RabbitMqService` whose only behaviour is `isEnabled()` and a log line: *"no API consumers wired yet"* | Infrastructure with zero producers and zero consumers, yet started by default in `pnpm dev` and probed by health checks. | Delete the service, config, probe, compose service, env docs and ADR placeholder note. | Low. | One fewer container and one fewer health dependency. | **Remove** |
| F6 | `packages/billplz`, `packages/chip`, `packages/hitpay`, `packages/effect`, `packages/payment-gateway` | Full vendor APIs (refunds, FPX banks, recurring…) as Effect programs **and** Promise façades | ~156 public methods and ~4,000 source lines for a port of **8 methods** the app calls (`createCheckout`, `fetchStatus`, `refund`, `readCallback`, `verifyCallback`, `concernsPayment`, `callbackEnvelope`, `dispose`). The app never uses Effect directly (decision E1: façades only), so Effect is a **second programming model** that every maintainer of these packages must learn, used by 73 files. | Keep the `PaymentGatewayPort` (a real swap point: 3 providers + fake). Implement each adapter with plain `fetch` + Zod for the 8 methods, and delete the unused vendor surface. Retire `@kit/effect` once nothing needs it. | Medium. Signature verification must keep its exact tests. | Thousands of lines and one paradigm gone; payment code readable by any TS developer. | **Simplify** (pending D2) |
| F7 | `packages/faker` | A re-implementation of FakerPHP on Effect, with locale data built in-house from open datasets | Single consumer: API seeds. `@faker-js/faker` covers the same need. Building and maintaining a faker library is a product of its own. | Use `@faker-js/faker` with a fixed seed. Keep the fixed logins and the KL/Malacca merchant as explicit fixtures. | Low–medium. Seed output changes; you rerun seeds. | Removes a library-sized maintenance burden. | **Replace** (pending D5) |
| F8 | `packages/*` | 67 packages; 23 `@kit/*` used only by `apps/api` (`api-key`, `apns`, `auth-session`, `billplz`, `chip`, `database`, `faker`, `fcm`, `github`, `hitpay`, `identity`, `jobs`, `logging`, `mfa`, `notifications`, `outbound-guard`, `outbox`, `pg-backup`, `reports`, `rls`, `seed-coverage`, `transaction-log`, `twilio`); 25 more used only by the API and other kits; `@workspace/docs-sync` has no workspace consumer | A package boundary per concern, each with its own `package.json`, build, lint, tsconfig, tests, coverage gate and README | A package with one consumer is a folder with extra build steps. Each adds turbo tasks, a dependency edge and a build-before-dev wait. Splitting `@kit/identity` / `@kit/auth-session` / `@kit/password` / `@kit/mfa` / `@kit/passkeys` / `@kit/magic-link` / `@kit/social-sign-in` puts one feature (sign-in) in 7 packages. | **Unless the kits are going to be published or split into their own repo (D2)**, fold API-only kits back into `apps/api/src` as modules. Keep packages with ≥2 real app consumers: `shared`, `ui`, `ui-native`, `ui-kit-logic`, `tokens`, `client`, `api-client`, `demo-accounts`, `docs-*`, `config`, `oxlint-config`, `typescript-config`, `tooling`. | Medium. Import rewrites (the codemod exists). | Roughly halves the workspace count; faster installs, builds and `dev` start; one place to read sign-in. | **Simplify** (pending D2) |
| F9 | `identity/application/commands/log-in/log-in.handler.ts` | `await this.crypto.hash(TIMING_EQUALIZER_PASSWORD)` on **every** login, then `compare` | Two bcrypt-12 operations (~0.25 s CPU each) per attempt, even when the account exists. It doubles login CPU and doubles the cost an attacker can impose per request. The timing protection only needs a **precomputed** dummy hash. | Compute the dummy hash once (lazily, memoised) and `compare` against it. Add a regression test that `hash` is not called per login. | Low. | Halves login CPU; removes a CPU-amplification vector. | **Fix** (a real defect) |
| F13 | `rules/` (14,368 lines), `docs/adr` (102), `docs/` (289 pages), `AGENTS.md` | The instructions a contributor must absorb | The patterns in F1–F3 are **mandated** by the rules (`21-oop-and-solid-principles.md`, `29-*`, `30-*`, the doc-comment template). Simplifying code without simplifying the rules means the next feature re-creates the layers. | After each code phase, rewrite the matching rule to describe the simpler default, and supersede the ADRs it reverses (one new ADR per reversal). Make `docs/technical/adding-a-feature.md` the one CRUD walkthrough. | Low. | The benchmark becomes reachable and stays reachable. | **Simplify** |

### P2

| # | Location | Existing | Problem | Proposed | Risk | Benefit | Decision |
|---|---|---|---|---|---|---|---|
| F10 | All packages and apps | Mandatory `How to use / Where to use / Design: <SOLID principle>` blocks on every member, including constructors (3,018 `**Design:**` lines) | Most restate the code ("Design: query", "Design: constructor injection"). Noise hides the comments that explain *why*. | A doc comment says what the function does and why, plus anything non-obvious (your Part 13 wording). Drop the template; keep real explanations. | None. | Shorter files, comments worth reading. | **Simplify** (D6) |
| F11 | `apps/admin` (1,730 `useCallback`, 389 `useMemo`), `apps/merchant` (244 / 72), `apps/web` (47 / 20) | Manual memoisation everywhere | No measurement backs it. The web apps don't run React Compiler, though mobile does (`babel-plugin-react-compiler` is already a dependency). | Enable React Compiler in the three Next apps (after reading the installed Next docs), confirm with React Profiler on 2–3 heavy tables, then remove manual memo where the compiler covers it. | Low–medium. Needs before/after render measurements. | Simpler components, same or better re-render behaviour. | **Simplify** |
| F12 | `packages/api-client-kit` (named `@kit/api-client`), `packages/api-client` (named `@workspace/api-client`), `packages/client` | One HTTP path split across 3 packages; folder names don't match package names | A newcomer searching for `@kit/api-client` finds the wrong folder. The "kit" half has 2 consumers, both of them the other two packages. | Merge `api-client-kit` into `api-client`; keep `client` (React hooks and providers for the 3 Next apps). | Low. | One package to read for "how does the frontend call the API". | **Simplify** |
| F14 | Catalog controllers + services | `@PlatformOperation(CATALOG_WRITE_OPERATION)` on the route **and** `runSystemOperation(CATALOG_WRITE_OPERATION)` in the service | The same fact is declared twice. They do different things today (request scope vs transaction scope), but a reader can't tell which one matters. | Investigate in the catalog phase: if the service transaction is the only DB access, the route-level scope may be redundant. **Change only with a proven RLS e2e result.** | Medium. Security boundary. | One declaration per operation. | **Investigate** |
| F15 | `docs/architecture/go-migration-plan.md` | A plan to replace NestJS + Prisma with Go + ent (memory: launch was tentatively 2027-02/03) | `apps/api-go` doesn't exist. If the plan is live, most of F1–F3 is effort on code that will be deleted; if it's dead, the doc misleads. | Decide (D1). If dead, mark it superseded. | None. | One clear future for the backend. | **Decide** |

### P3

| # | Location | Note | Decision |
|---|---|---|---|
| F16 | `@kit/authorization/ability` → `@workspace/shared` `ability.ts` → `@workspace/client` provider | Three hops for two small functions. Correct behaviour, only extra indirection. | Simplify when F8 happens |
| F17 | `apps/api/src/contexts/README.md` + `public-api.ts` per context | Good: one import surface per context. Keep. | Retain |
| F18 | 98 controllers with up to 6 stacked decorators per route | Fine. Each decorator is a real concern (rate limit, permission, operation, idempotency, docs, response schema). | Retain |

---

## 4. Infrastructure: does each component earn its place?

| Component | Used by (measured) | Problem it solves | Already solved elsewhere? | Verdict |
|---|---|---|---|---|
| **PostgreSQL** | everything | system of record, RLS | — | **Keep** |
| **Redis** | throttler storage (`@kit/rate-limit`), BullMQ, app cache, ops live store, broadcast channel | shared state across API replicas | — | **Keep**: one Redis, several real jobs |
| **BullMQ** (on Redis) | 21 processor/queue files: outbox sweep, email relay, retention jobs, crons, tier review | retried background work that survives restarts | — | **Keep** |
| **Kafka** | outbox → `analytics-consumer` → `AnalyticsEvent` | cross-service event fan-out | the only consumer writes a table nothing reads | **Remove** (D3) |
| **RabbitMQ** | nothing (placeholder) | none today | — | **Remove** |
| **Mailpit** | local email capture | dev only | — | Keep (dev) |
| **bull-board** | queue UI in dev | dev only | the admin ops queue page covers it | Optional; keep for now |

---

## 5. What is complicated but **right** (keep it, and say why)

These go into `RETAINED-COMPLEXITY.md` when work starts.

| Component | Why it stays |
|---|---|
| RLS generated from `apps/api/prisma/security/*` → `prisma/rls/*.sql` + manifest; `security-doctor` | The database is the last line of tenant isolation. Generated SQL is reviewable and deterministic. **Never edit the generated SQL by hand.** |
| `TenantTransactionService` / `RlsPool` / `SET LOCAL` per transaction; runtime role proof | Fail-closed tenant context. Without it, one missed `where tenantId` leaks data. |
| System-operation registry (`system-operation-names.ts`, `prisma/system-operations/*`) | An explicit, audited allowlist of every RLS bypass. Verbose but load-bearing. |
| Authorization kernel with explicit DENY, record ACL, separation of duties, escalation policy | Real business rules, already simplified once (`authorization-simplification-plan.md`). |
| Frontend CASL as a projection | Correct by design: no second engine. |
| Transactional outbox + after-commit publisher + in-transaction domain events | Guarantees "commit and email/notify" without dual-write bugs. |
| Optimistic locking (`version`) and soft delete | Data-integrity conventions. Keep the **behaviour**, drop the generic engine (F1). |
| Aggregates with behaviour: `UserAccount`, `CustomerTierStanding`, claims, POS checkout | Genuine domain rules with unit tests. |
| Idempotency keys on create/payment routes | Required for payments and safe retries. |
| Zod contracts in `@workspace/shared` | One contract for API, web and mobile. |

---

## 6. Security and reliability observations

| Item | Status |
|---|---|
| Input validation | Zod at every controller boundary (`@ZodBody`, `@ZodParams`, `@ZodListQuery`) — good |
| Tenant isolation | RLS + server-verified tenant (ADR 017) — good |
| Password handling | bcrypt-12, timing-equalised. **F9** doubles the cost per login |
| Rate limiting | Redis-backed, per policy — good |
| Unused infrastructure | RabbitMQ and Kafka each widen the attack and patching surface (F4, F5) |
| Secrets/env | Typed, Zod-validated config — good; Kafka/RabbitMQ variables go away with them |

---

## 7. Performance observations

| Item | Finding |
|---|---|
| Login | **F9**: 2× bcrypt per attempt |
| Frontend re-renders | Unmeasured manual memoisation (F11); measure before and after |
| `pnpm dev` / CI | 67 workspaces, plus Kafka and RabbitMQ started by default; F4, F5 and F8 reduce start time (to be measured, not assumed) |
| N+1 | An N+1 e2e suite already exists (`e2e/n-plus-one.e2e-spec.ts`); keep it as the guard while refactoring |
| Tier settings read | `PrismaTierSettingsStore.settings` does a second `findFirst` for the editor's name; a `select` with relation would be one query. Minor |

---

## 8. Red-flag checklist (Part 11)

| # | Red flag | Found? | Where |
|---|---|---|---|
| 1 | Service forwarding to service | **Yes** | `TierSettingsService` → `TierSettingsStore`; many handlers → one service call |
| 2 | Repository only forwarding Prisma | **Yes** | catalog repositories via `BaseRepository` (F1) |
| 3 | Multiple interfaces for one contract | Partly | `UnitOfWork` port + `RlsTransactionRunner` + `ScopeFactory` + `TenantTransactionRunner` around one transaction |
| 4 | Generic factories for simple construction | **Yes** | `*-scope.factory.ts` per context |
| 5 | Abstract class with one trivial use | **Yes** | `BaseRepository` / `PrismaBaseRepository` (2 subclasses) |
| 6 | Deep folders with little separation | **Yes** | `application/commands/<name>/<name>.command.ts + handler.ts` × 258 |
| 7 | Excessive conversions | Partly | row → `toDomain` → entity → `toRecord()` in catalog |
| 8 | Multiple sources of truth | No | auth state lives in the API session plus TanStack Query |
| 9 | Duplicated business rules | No (checked: CASL is a projection) | — |
| 10 | Excessive DI tokens | **Yes** | 275 symbols, 202 `useFactory` |
| 11 | Generic CRUD engine | **Yes** | F1 |
| 12 | Unnecessary event-driven architecture | **Yes** | Kafka analytics path (F4); in-process events are fine |
| 13 | Over-complicated error framework | No | `DomainError` → status map is fine |
| 14 | Re-implementing framework features | **Yes** | hand-wired DI via `useFactory` (F2); faker (F7) |
| 15 | Excessive config files | Partly | one `package.json`/tsconfig/oxlint/vitest per kit × 67 (F8) |
| 16–17 | Unneeded utilities / over-generic types | **Yes** | 12-generic repository |
| 18 | Unneeded React providers | No major case | 15 providers in `@workspace/client`, each with a real concern |
| 19 | `useEffect` for derived state | Low | 120 in admin; spot-check during F11 |
| 20 | Unmeasured `useMemo`/`useCallback` | **Yes** | F11 |
| 21 | Redundant API wrappers | **Yes** | F12 |
| 22 | Duplicate validation | No | Zod contracts are shared |
| 23 | Unnecessary caching | No | Redis cache use is bounded |
| 24 | Premature microservices | **Yes** | analytics-consumer (F4) |
| 25 | Abstractions for a pattern's sake | **Yes** | F1, F2, F3, F6, F10 |

---

## 9. Decisions only you can make (needed before Phase 4)

Several of these **reverse decisions you made earlier**, which is why I'm asking rather than assuming.
Owner answers recorded 2026-12-07.

| # | Question | My recommendation | Owner answer (2026-12-07) | Effect on this plan |
|---|---|---|---|---|
| D1 | Is the NestJS → Go migration still planned? | Mark it superseded; simplify NestJS instead | **KIV (on hold); assume it is not happening** | All backend steps go ahead on NestJS |
| D2 | Will the `@kit/*` packages be published or split into their own repo (the "phase 7" split)? | No | **Yes: they will be published or split** | F6 and F8 dropped: kits stay packages with their full APIs; F12 dropped |
| D3 | Remove Kafka + analytics-consumer + `AnalyticsEvent`? | Yes | **No: the admin panel will show internal analytics from it** | F4 dropped; Kafka, the consumer and `AnalyticsEvent` are retained for that use |
| D4 | Remove the CQRS bus everywhere, or only stop adding it to new code? | Everywhere, one context per step | **Everywhere, one context at a time** | F3 goes ahead |
| D5 | Replace `@kit/faker` with `@faker-js/faker`? | Yes | **Yes** | F7 goes ahead |
| D6 | Drop the `How / Where / Design:` doc-comment template? | Yes | **Yes** | F10 goes ahead |
| D7 | Coverage target: 100% or >95%? | >95% | **100% on all four metrics** | Every step keeps 100% |

---

## 10. What happens to each finding after the decisions (2026-12-07)

The full plan, including what is kept and the per-context order, is in
[PROPOSED-ARCHITECTURE.md §7](./PROPOSED-ARCHITECTURE.md). The checklist is [implementation.md](./implementation.md).

| Finding | Priority | Outcome | Step | Reason |
|---|---|---|---|---|
| F1 generic `BaseRepository` | P1 | **Goes ahead** | 3, 4 | — |
| F2 pass-through ports, entities, tokens, factories | P1 | **Goes ahead** | 3, 5, 6 | — |
| F3 CQRS bus | P1 | **Goes ahead**, one context at a time | 6 | D4 |
| F4 Kafka + analytics-consumer | P1 | **Dropped (kept)** | — | D3: they feed the planned admin analytics view |
| F5 RabbitMQ | P1 | **Goes ahead** | 2 | — |
| F6 payment kits + Effect | P1 | **Dropped (kept)** | — | D2: kits will be published |
| F7 `@kit/faker` | P1 | **Goes ahead** | 9 | D5 |
| F8 fold single-consumer kits | P1 | **Dropped (kept)** | — | D2 |
| F9 double bcrypt on login | P1 | **Goes ahead** (bug fix) | 1 | — |
| F10 doc-comment template | P2 | **Goes ahead** | 11 | D6 |
| F11 manual memoisation | P2 | **Goes ahead**, measured | 10 | — |
| F12 merge API-client packages | P2 | **Dropped (kept)** | — | D2: `@kit/api-client` is a publishable kit |
| F13 rules and ADRs | P1 | **Goes ahead** | 12 | — |
| F14 duplicated operation declaration | P2 | **Investigate** | 7 | — |
| F15 Go migration plan | P2 | **Record as KIV** | 13 | D1 |
| F16 three-hop CASL helpers | P3 | **Kept** | — | D2: the hop through `@kit/authorization` is the published kit's API |
| F17 `public-api.ts` per context | P3 | **Kept** | — | Good as is |
| F18 stacked route decorators | P3 | **Kept** | — | Each one is a real concern |
| Tier settings 2 queries → 1 | P2 | **Goes ahead** | 8 | — |

| Roll-up | Count |
|---|---|
| Findings going ahead (including investigate and record) | 12 of 19 |
| Dropped by the owner's decisions | 5 (F4, F6, F8, F12, F16) |
| Kept because they're already fine | 2 (F17, F18) |

## 11. How the numbers were measured

| Metric | Method |
|---|---|
| File/line counts | `find … -name '*.ts' -not -path '*__tests__*'` per workspace |
| Package consumers | Every `apps/*/package.json` and `packages/*/package.json` dependency map, inverted |
| CQRS, ports, tokens, factories | Filename suffixes (`*.command.ts`, `*.port.ts`, …) and `grep` for `Symbol("…")`, `@Inject(`, `useFactory`, `commandBus.execute` / `queryBus.execute` |
| `BaseRepository` subclasses | `grep "extends PrismaBaseRepository"` |
| `AnalyticsEvent` readers | `rg "analyticsEvent|AnalyticsEvent"` across `apps` and `packages`, excluding migrations and tests |
| Payment surface | public members in `packages/{billplz,chip,hitpay}/src` vs `gateway.*(` calls in `contexts/payments` |
| Hooks | `rg -c "useCallback\("` etc. per app |
| Sample-category footprint | non-test, non-migration, non-generated files whose text mentions `sample category` |
