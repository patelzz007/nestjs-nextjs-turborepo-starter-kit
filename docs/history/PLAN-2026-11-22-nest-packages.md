# Plan — the API's reusable parts as public NestJS packages (written 2026-11-22)

Goal: every reusable part of `apps/api`, the plumbing and the full features alike, lives in its own package: first under this repository's `packages/`, then in a public packages repository of its own (§6a), published under one public npm scope. Changing one means opening one package. Every product built on the kit gets the change by bumping a version. Business rules (what a reward is, who an Owner is, what a till does) stay in the app.

Inspired by the [nestarc organization](https://github.com/orgs/nestarc/repositories) (17 repositories, one maintainer), but built as **one monorepo with one version line**. Their packages are separate repositories with separate versions, and their own README needs `as unknown as` to make three of them compose. That is exactly the problem one repository avoids.

Status: **planning only, nothing built.** All structural decisions are made (§1). The scope name and the first publish are deliberately left until every package has moved (§2).

---

## 1. Decisions already made (the owner, 2026-11-22 and 2026-11-23)

| Question | Decision |
|---|---|
| Plumbing only, or the full features too? | **All of them** |
| Webhooks, feature flags, privacy | **In this effort, not deferred** |
| Authorization | **Extract every generic part.** The business rules stay where they are |
| Private `@workspace/*` names first, public later? | **Public scope from the start** |
| `rules/01` "one consumer stays in the app" | Superseded for these packages: the kit's products are the second consumer (ADR 099, §8) |
| P2 License | **MIT**. A `LICENSE` file in every package and in the packages repository |
| P3 Package names | **Short and singular, no `nest-` prefix**: `@<scope>/webhook`, `@<scope>/feature-flag`, `@<scope>/api-key`, `@<scope>/rate-limit` (nestarc's style). Names that are already a domain noun stay as they are (`core`, `database`, `rls`, `http`, `messaging`, `tenancy`, `cache`, `idempotency`, `storage`, `encryption`, `audit`, `personal-data`, `privacy`, `authorization`) |
| P5 Where the packages live | **Their own repository**, so it can go public while this one may go private. Built here first, split out with history in phase 7 (§6a) |

## 2. Decisions still open (the owner), both deferred on purpose

| # | Question | Until then |
|---|---|---|
| P1 | The npm scope name (an npm organization must be created for it) | Decided once every package has moved. Phases 0–6 use a **working scope** picked in phase 0; every package is `"private": true` and consumed through `workspace:*`, so nothing can reach npm by accident. The rename to the real scope is one mechanical commit before the first publish. This plan writes `@<scope>` |
| P4 | When the first publish happens | Decided once done. Publishing is outward-facing and permanent (npm does not allow re-using a version), so the first `npm publish` waits for an explicit go |

## 3. The rules every package follows

| # | Rule | Why |
|---|---|---|
| R1 | **A public package depends only on public packages and npm.** Never on `@workspace/*`: those are private and do not exist on npm | The generic parts of `@workspace/shared` and `@workspace/messaging` that packages need move into public packages first (phase 0) |
| R2 | **No package imports from `apps/*`**, and no cycles between packages. Enforced by `packages/oxlint-config/import-boundaries.js` | `rules/01` dependency direction |
| R3 | **Database access through structural delegate ports, no casts.** A package declares the exact Prisma delegate shape it uses (`interface WebhookEndpointStore { findMany(args: …): Promise<WebhookEndpointRow[]> … }`). The app passes `tx.webhookEndpoint`, and the app's typecheck proves its generated client satisfies the port | The generated client belongs to the app (one `schema.prisma`), so a package cannot import it. A cast (nestarc's answer) is banned. A second Prisma client would break the one-transaction unit of work and RLS |
| R4 | **Models ship as a fragment.** Each package that owns tables ships `prisma/<package>.prisma`. `prisma/engine/schema-engine.ts` (`db:schema`) merges it into a managed block of the one `schema.prisma`, and `db:schema --check` fails on drift | One schema, generated migrations (ADR 078), the base model engine stays authoritative |
| R5 | **Security travels with the tables.** A package exports its `table-policies` entries, its system-operation registry entries, its withheld privileges and its change-capture list. The app's declarations spread them in. The generator still writes one set of SQL files | Adding the package cannot forget its RLS. `table-policies.ts` already refuses to compile without every model |
| R6 | **Permissions are data the package declares, never decides.** A feature package exports its catalogue resources and actions. The app's catalogue includes them, and the app's roles decide who holds them | Who may do what is business logic |
| R7 | **No env reads.** Options come through `forRoot()` / `forRootAsync()`, validated by zod at startup | What `packages/messaging` already does (`messaging-options.ts`) |
| R8 | **Contracts are an entry of their own** (`@<scope>/webhook/contracts`): zod schemas and routes only, platform-neutral | `packages/api-client`, web and mobile import contracts. Mobile's lint boundary refuses Node or NestJS code |
| R9 | **NestJS, Prisma, zod and pg are peer dependencies** | One copy in the app, otherwise decorators and DI tokens break across two copies |
| R10 | **Seeds come from the package too.** A package exports seed builders that fill every column. The app's seed calls them | Seed coverage keeps passing with every table filled |
| R11 | **Tests move with the code**: unit tests in the package's `__tests__/`, coverage above 95% on all four metrics, untested files counted. Database and HTTP e2e tests stay in `apps/api`, which is the proof the parts work together. Before the split (§6a), the packages repository gets its own small example app with Postgres e2e, so it proves itself without this one | Same thresholds as every workspace |
| R14 | **Splittable at any moment.** A package's dev tooling (tsconfig, lint config, vitest config) comes only from other public packages or a `tooling` folder that moves with them, never from `@workspace/tsconfig` or `@workspace/oxlint-config` | Otherwise the phase 7 split has to rewrite every package's config |
| R12 | **Every extraction is a pure move.** Behaviour, OpenAPI document, `db:security-snapshot` and test assertions are identical before and after. Improvements come in a separate change | A failure during a move then has one cause |
| R13 | Every package has a README in the `rules/14` shape: what it is, runtime, public exports, options, required models, forbidden consumers | `rules/01` |

## 4. The packages

### Foundation (everything else builds on these)

| Package | Moves from | Contains |
|---|---|---|
| `@<scope>/core` | `src/platform/application` (actor context, clock port, unit-of-work port, app errors, events, system-operation name machinery), `src/platform/domain` (aggregate root, domain event, errors), the generic parts of `packages/shared` (error envelope schema, list query grammar, zod helpers) | The kernel every context imports: 27–51 imports per context today |
| `@<scope>/database` | `src/prisma/` (tenant transaction, RLS context and pool, system-operation registry runtime, tenant context, correlation), `platform/infrastructure/persistence` (base repository, soft delete and cascade, unique-violation mapping, list query translator), `platform/infrastructure/unit-of-work` | nestarc's tenancy, soft-delete and pagination, in our stronger form |
| `@<scope>/rls` | `apps/api/prisma/security/` (generator, apply, check, explain, snapshot, benchmark), including the `manifest.json` writer the doctor reads | Build-time and CLI only, never loaded by the running API. The doctor itself is Go (§4a) |
| `@<scope>/http` | `platform/presentation/http` (global exception filter and envelope, validation, versioning, security guards and decorators, current actor, throttling, client info) | nestarc's safe-response, plus our guards |
| `@<scope>/messaging` | `packages/messaging` (renamed) + `platform/infrastructure/outbox` + `platform/infrastructure/jobs` (signed tenant job context) | nestarc's outbox, inbox and jobs |
| `@<scope>/tenancy` | The mechanism only: `TenancyMode`, the default-tenant boot check, tenant resolution from the route or credential, the membership port, `platform/infrastructure/tenancy` | The tenant record, KYB, lifecycle and slugs stay in `contexts/tenancy` |

### Plumbing

| Package | Moves from |
|---|---|
| `@<scope>/cache` | `platform/infrastructure/cache`, `platform/infrastructure/redis` |
| `@<scope>/idempotency` | `platform/infrastructure/idempotency` (ADR 061) |
| `@<scope>/rate-limit` | `platform/infrastructure/rate-limiting` + `platform/application/rate-limiting` (ADR 071) |
| `@<scope>/storage` | `platform/infrastructure/storage` (S3, CDN invalidation) |
| `@<scope>/encryption` | `platform/infrastructure/encryption` (tenant keys port; key records stay app tables via R3) |
| `@<scope>/audit` | `platform/infrastructure/audit` + the generic part of `contexts/audit` + the data-change capture declarations (ADRs 025, 051, 078) |
| `@<scope>/personal-data` | `platform/application/personal-data`, `platform/infrastructure/personal-data`: the export and erasure ports every context implements |
| `@<scope>/api-key` | Hashing, scopes, the API-key guard and principal from `platform/presentation/http/security/api-keys`. Tills and terminals stay in `contexts/pos` |

### Features

| Package | Moves from | Stays in the app |
|---|---|---|
| `@<scope>/webhook` | `contexts/webhooks` (inbound and outbound, 82 files), models `WebhookEndpoint`, `WebhookEvent`, `WebhookDelivery`, `ReceivedWebhook`, contracts from `packages/shared/src/contexts/webhooks` | The admin and merchant pages (UI is product-specific); which events the product emits |
| `@<scope>/feature-flag` | `contexts/feature-flags` (53 files), the flag, override, group, exposure and experiment models, contracts | The product's flag catalogue (which flags exist); the pages |
| `@<scope>/privacy` | `contexts/privacy` (16 files), `AccountErasure`, contracts | What each context exports and erases (each context implements the `personal-data` ports) |
| `@<scope>/authorization` | See §5 | See §5 |

`GithubWebhookSubscription` / `GithubWebhookDelivery` belong to `contexts/integrations-github` and stay there; they use the webhook package's inbound receiver.

### 4a. Go, and only where it stands alone (owner, 2026-11-23)

Everything that plugs into NestJS (guards, modules, Prisma transactions, DI) stays TypeScript; Go cannot run inside the API's process. Go is used for **standalone programs that never run inside an API request**:

| Program | Status | How it talks to the rest |
|---|---|---|
| `security-doctor` | Planned (tenant isolation plan, B.7a) | PostgreSQL only; reads the `manifest.json` that `@<scope>/rls` generates |
| A future high-volume worker (for example, fanning out very large webhook delivery volumes) | Not planned yet; written in Go when a real load needs it | Only through the queue and the database: the same job and event contracts the TypeScript side uses, never a direct call |

Each Go program is its own Go module (`go.mod`), shipped as a static binary. At the split (§6a) the doctor moves to the packages repository too, released as a downloadable binary and through `go install`.

### 4b. Payment gateways: Billplz, CHIP and a new HitPay (owner, 2026-11-24)

The owner's rule: **the payments "base" stays in this repository; everything specific to one gateway goes into a package**, so other people can use the gateways without our app.

#### What goes where

| `@<scope>/payment-gateway` (public, framework-free) | `contexts/payments` (stays in the app: the base) |
|---|---|
| The gateway port: `PaymentGatewayPort`, `CheckoutRequest`, `CheckoutSession`, `GatewayPaymentUpdate`, `GatewayCallback`, `RefundOutcome`, with its **own** status and currency schemas (R1: no `@workspace/shared` types) | `PaymentIntent` aggregate, its tables, statuses and state machine |
| The injectable HTTP function (`ProviderHttp` today) and `PaymentGatewayError` | Which gateways are configured: the registry, reading `BILLPLZ_*`, `CHIP_*`, `HITPAY_*` env and passing plain settings in (R7) |
| `./billplz`: the adapter, its `x_signature` check, its delivery identity (`id:state:paid:paid_at`) | Callback routes (`POST /payments/callbacks/<gateway>`), the inbox, idempotent processing (ADR 081) |
| `./chip`: the adapter, its RSA `X-Signature` check, its delivery identity | Refund policy (who may refund, how much, audit), reconciliation job |
| `./hitpay`: **new**, see below | Permissions, merchant capability, every page and its labels |
| `./testing`: the fake gateway, for anyone's tests | The mapping from the package's statuses to `PaymentStatus` (one exhaustive `switch`) |
| Money helpers: minor units ↔ the decimal strings some gateways use (`"599.00"`), integer-only, never floats | `packages/shared` contracts: they import the package's schemas instead of re-declaring them |

Each adapter now exposes, beside the port methods, `verifyCallback(callback)` and `callbackEnvelope(callback)` (delivery id and event type). The app wraps them into the inbound receiver's verifier and profile. The adapters then no longer import `contexts/webhooks/inbound`: today `chip.provider.ts` does, which is the one thing stopping them leaving.

**Why one package with an entry per gateway, not three packages.** The gateways share one port and one money helper, and have no dependencies of their own (`fetch` and `node:crypto` only). One install, one version (we use fixed versioning anyway), and an unused gateway is never loaded. Peer dependency: `zod` only. No NestJS, no Prisma, so it also works in Express, Fastify or Next.js apps: a bigger audience than the rest of the set.

#### A second new package: `@<scope>/signature`

The signature checks (HMAC-SHA256 hex header, RSA-SHA256 header, Billplz `x_signature`, Standard Webhooks, Twilio) are pure crypto over the raw bytes. Both `payment-gateway` and `webhook` need them, and `payment-gateway` must not pull in the NestJS-dependent `webhook` package. So they move to `@<scope>/signature`, which has no dependencies at all. `webhook` re-uses it; there is no second copy.

#### HitPay: what the adapter must handle (from HitPay's API docs, read 2026-11-24)

| HitPay behaviour | What the adapter does |
|---|---|
| Base URLs `https://api.hit-pay.com/v1` and `https://api.sandbox.hit-pay.com/v1`; auth header `X-BUSINESS-API-KEY`; `X-Requested-With: XMLHttpRequest` required | Settings: `apiKey`, `salt`, `sandbox`. A production guard like Billplz's: sandbox on in a deployed production environment fails at startup |
| Create: `POST /payment-requests`, **form-encoded**, `amount` as a decimal string (`"599.00"`), `reference_number`, `redirect_url`, `email`, `name`, `purpose` | `reference_number` carries our payment id; the amount goes through the money helper; `allow_repeated_payments` stays false |
| The webhook URL is **registered in HitPay's dashboard** (or `POST /v1/webhook-events`), not sent per payment. The per-request `webhook` field is deprecated | The port's `callbackUrl` is ignored by this adapter (documented on the port). A runbook step registers `https://<api>/payments/callbacks/hitpay` per environment for `payment_request.completed` and `payment_request.failed`. HitPay only accepts public HTTPS, so local testing needs a tunnel |
| Callback: the payment request as JSON, `Hitpay-Signature` = hex HMAC-SHA256 of the raw body with the endpoint's salt | Our existing HMAC-SHA256 hex header check, header `hitpay-signature`, no prefix. Delivery id `id:status:updated_at` from the signed body (HitPay sends no delivery-id header) |
| Statuses `pending`, `completed`, `failed`, `expired`, `canceled`, `inactive`; each charge in `payments[]` can be `refunded` / `partially_refunded` | `completed` → PAID, `failed` → FAILED, `expired` / `canceled` / `inactive` → CANCELLED, fully refunded charge → REFUNDED, else PENDING. Exhaustively tested |
| Refund: `POST /v1/refund` with the **charge's** `payment_id` (inside `payments[]`), not the payment request id; answer `status: succeeded` | `refund()` first reads the payment request, takes its succeeded charge, then refunds it. `succeeded` → `refunded`. Partial refunds allowed |
| Refunds made in HitPay's dashboard arrive as `charge.updated`, whose payload does not clearly name the payment request | Not subscribed. Reconciliation (`fetchStatus`, reading `refunded_amount`) catches them. **To confirm in the sandbox**; if the charge does carry its payment request id, we subscribe |
| Rate limit: 70 payment requests a minute, 400 calls a minute overall | A 429 becomes a retryable `PaymentGatewayError`; noted in the README |
| Minimum amount 0.30 | Our platform minimum (RM 1.00) is already higher |

#### Changes in the app for HitPay

| Where | Change |
|---|---|
| `packages/shared` payments schemas | `HITPAY` in `PaymentProviderNameSchema`; refundable through the API: yes |
| `schema.prisma` | `HITPAY` in `PaymentProvider` and the inbound webhook provider enum. Generated migration (ADR 078) |
| Seeds | A HitPay payment intent and callback in the development scenario, every column filled |
| Config (`api-env.input.ts`, `api-env.rules.ts`, grouping, types) | `HITPAY_API_KEY`, `HITPAY_SALT` (secrets), `HITPAY_SANDBOX`; all-or-none like the others; production guard |
| Registry and `payment-callback-reception.ts` | HitPay configured when its settings exist; its callback profile |
| `payment-callbacks.controller.ts` | `POST /payments/callbacks/hitpay` (public, signature-checked, OpenAPI documented) |
| Merchant capability text, merchant new-payment page, admin received-webhooks filter, enum filter options | "Billplz, CHIP or HitPay"; the provider label in every language file |
| Docs | ADR 020 amended (third gateway; dashboard-registered callbacks), a HitPay setup runbook, env reference |

#### Order and effort

R12 still holds: first a **pure move** of Billplz, CHIP and the fake gateway, then HitPay as its own change.

| Step | Days |
|---|---|
| `@<scope>/signature`: move the five checks, unit tests to 95% | 2 |
| `@<scope>/payment-gateway`: port, money helper, Billplz, CHIP, testing; app registry rewired; behaviour, OpenAPI and callbacks identical | 3 |
| HitPay adapter in the package, unit tests from recorded sandbox payloads | 3–4 |
| App wiring: enum, migration, env, seeds, route, labels, docs | 2–3 |
| Sandbox run end to end: checkout, callback through a tunnel, refund, reconciliation. Manual, needs your sandbox keys; reported as NOT VERIFIED in CI | 1 |
| **Total** | **11–13** |

It slots in as **phase 1b**, right after the `cache` pilot. Neither package needs `core`, `database` or NestJS, so they don't wait for phases 2–6.

## 5. Authorization: what moves, what stays

| Moves to `@<scope>/authorization` (generic) | Stays in `contexts/authorization` (the product's rules) |
|---|---|
| The decision engine: `domain/access/access-decider.ts`, `access-request.ts`, `access-facts.ts`, `allow-paths.ts` (role, live grant, share, ownership; deny by default, ADR 067) | The permission catalogue's content: which resources and actions exist |
| The generic policies: `rbac-escalation`, `separation-of-duties`, `protected-role-holder`, `permission-holders` | The role templates (Owner, Manager, Cashier) and their seeded permissions |
| The model: `Role`, `Permission`, `UserAuthorization`, `SupportAccessGrant` aggregates; models `Role`, `Permission`, `RolePermission`, `UserRole`, `UserPermission`, `ResourceAcl`, `PermissionAuditLog`, `SupportAccessGrant` | `tenant-access.policy.ts` (the Owner guardrails), the merchant capability map (`MERCHANT_CAPABILITY_PERMISSION`) |
| The commands with no product knowledge: role and permission create, revise, remove, restore; assign and unassign; time-bound grants and their expiry; support access request, approve, revoke, expire; the registry syncs; audit purge | `store-scope.ts`: stores are a product concept. If a second product needs a sub-tenant scope, it is generalised then, not now |
| The kernel service, its cache and cross-instance invalidation (ADR 004) | Which routes check which verb (each controller) |
| The RLS building blocks: `app_has_permission`, `app_permitted_tenants`, `app_permitted_stores` generator functions and the `permitted()` rule (into `@<scope>/rls`) | The `capability-access.ts` declarations |
| The CASL projection: `abilityRules` and `defineSessionAbility`, as `@<scope>/authorization/ability` (ADR 091; no conditions in the browser) | The admin role editor and merchant team pages |

The test of the split: the package's code never names a resource, a role template or a tenant role. A test greps its source for the catalogue's nouns and fails on any.

## 6. Phases

Each phase ends with the whole gate green, and every move follows R12.

| Phase | What | Why this order |
|---|---|---|
| 0 | Tooling: working scope (P1), MIT license, Changesets (fixed versioning: every package shares one version), `tsrs` build per package, package template (`pnpm tools scaffold-package`), import-boundary lint, the `db:schema` fragment merge (R4), coverage config. **Plus the tenant isolation plan (`PLAN-2026-11-22-tenant-isolation-hardening.md`) runs first**, so `prisma/security` changes before it moves, never while it moves | Nothing moves until the shape is enforceable |
| 1 | **Pilot: `@<scope>/cache`** (8 files, depends only on config) | Proves R1–R14 on the smallest piece |
| 1b | `signature`, then `payment-gateway` (pure move of Billplz, CHIP, fake), then **HitPay** as a separate change (§4b) | Framework-free, so it needs nothing from phases 2–6 |
| 2 | `core`, then `database`, then `rls` | Every other package imports them |
| 3 | `http`, `messaging`, `tenancy` | The request and event edges |
| 4 | `idempotency`, `rate-limit`, `storage`, `encryption`, `personal-data`, `audit`, `api-key` | Plumbing on the foundation |
| 5 | `webhook`, `feature-flag`, `privacy` | Full features, each with models, contracts, policies and seeds (R4–R10) |
| 6 | `authorization` (§5) | Last: the most imported context (51 actor-context imports, 30 security imports) |
| 7 | Split into the packages repository (§6a), then P1 (scope) and P4 (first publish). Docs pages per package on that repository's own site | Products switch from copying to installing |

### 6a. The split (phase 7)

Why build here first and split at the end: during phases 0–6 every move changes a package **and** the app that uses it. In one repository that is one commit, typechecked and tested together. Across two repositories every move would be two releases.

| Step | What |
|---|---|
| 1 | Create the new repository (private until P4). Copy the public packages with their history: `git filter-repo` keeping only the package folders and the R14 tooling folder |
| 2 | Its own CI: format, lint, typecheck, unit tests with coverage, and Postgres e2e through the example app (R11). Changesets release workflow with npm provenance (works because that repository is public) |
| 3 | Rename the working scope to the real one (P1), one commit |
| 4 | First publish at one version, after an explicit go (P4) |
| 5 | This repository swaps `workspace:*` for the published version (exact pin), deletes its copies of the package folders, and the whole gate runs green against the installed packages |

**What changes for day-to-day work after the split.** Until phase 7, a fix is made in this repository's `packages/` folder. After it, a fix is made in the packages repository, released, and this repository bumps one version. For a change that touches both at once, a pnpm `overrides` entry pointing at a local checkout (`link:../<packages-repo>/packages/<name>`) lets both be developed together before the release; that entry is never committed.

Rejected: keeping the source here and mirroring it out one-way. If this repository goes private, fixes and pull requests made in the public one could not flow back, and there would be two sources of truth.

## 7. Risks

| Risk | Mitigation |
|---|---|
| Size: about 500 files move and every context's imports change | Pure moves (R12), one package per change, a codemod for import paths. No re-export shims left behind: shims become permanent second names |
| Two copies of NestJS or Prisma in a product | R9 peer dependencies, plus a test that the API resolves one copy of each |
| A package's port drifts from the schema | R3 makes it a compile error in the app, not a runtime surprise |
| Mobile pulls in Node code through a contracts entry | R8, and the existing mobile import boundary |
| A product needs a different version of one package | Fixed versioning on purpose: products upgrade the set together, as with NestJS itself |
| The tenant isolation plan and this one both touch `prisma/security` | Phase 0 runs that plan first |
| A breaking change reaches products | Semver, Changesets changelogs, and the packages' own e2e coverage through `apps/api` before every release |
| A package quietly depends on this repository, and the split breaks it | R1 and R14, enforced by lint from phase 0, so the split is a copy, not a rewrite |
| After the split, a fix needs a release before this repository sees it | The local `overrides` link in §6a for development; releases are cheap with Changesets |
| Accidental publish under the working scope | Every package stays `"private": true` until P4 |
| HitPay behaves differently from its docs (refund events, the charge id) | Recorded sandbox payloads drive the unit tests; a manual sandbox run before HitPay is enabled anywhere |
| A gateway changes its API | Each adapter validates every answer with zod and fails closed (`PaymentGatewayError`); nothing is marked paid on an answer it can't read |

## 8. ADR 099 (draft, written to `docs/adr/` with its cover when approved)

**Title:** Reusable API parts as public packages.

**Context.** `rules/01` keeps code used by one app in that app. `apps/api` is the only NestJS app, so its plumbing and generic features sit beside the product's business rules. Products built on the kit copy them and drift, and a fix must be re-applied by hand in each.

**Decision.** The parts in §4 move to `packages/`, built by the rules in §3, then split into one public MIT-licensed packages repository, published as `@<scope>/*` at one shared version. The products built on the kit are their second consumer, which satisfies `rules/01`'s promotion rule. Business rules stay in `apps/api`, which installs the packages from npm after the split.

**Alternatives.** One repository per package, nestarc's way: rejected, because packages could no longer be typechecked together, and each would need its own compatibility matrix. Keeping the packages in this repository for good: rejected, because this repository may go private while the packages are meant to be public. Building in a separate repository from day one: rejected, because every move would need two coordinated releases. Private packages renamed later: rejected by the owner, since a rename touches every import twice. Leaving everything in the app: rejected, because products keep drifting.

**Consequences.** `rules/01`'s layout and package dependency graph gain the new packages until the split, then lose them to installed dependencies. A change to a package is a release. Packages need semver discipline and changelogs. The kit's own API stays the first consumer and the fullest integration test of every package.

## 9. Completion gate (each phase)

```bash
pnpm run format
pnpm run lint
pnpm run typecheck
pnpm run test
pnpm run test:e2e
pnpm run ci:local
```

Plus, for every move: `pnpm --filter @workspace/api db:security-snapshot --compare` with no difference, the OpenAPI document unchanged, and `db:schema --check` clean.
