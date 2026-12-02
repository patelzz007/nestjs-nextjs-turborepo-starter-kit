# Implementation — tenant isolation hardening, then the public packages (written 2026-11-24)

The working checklist for the whole programme, from the first test change to the packages living in their own public repository. It is the **what to do, in what order, and what never to do**. The two plans hold the reasoning and the detail behind each step, so read the matching plan section before starting a step:

| Plan | Covers |
|---|---|
| [PLAN-2026-11-22-tenant-isolation-hardening.md](PLAN-2026-11-22-tenant-isolation-hardening.md) | Phase 0a: parts E, A, B (incl. the Go doctor, B.7a), D, A.5, C.1 |
| [PLAN-2026-11-22-nest-packages.md](PLAN-2026-11-22-nest-packages.md) | Phases 0b–7: rules R1–R14 (§3), the packages (§4), Go programs (§4a), payment gateways and HitPay (§4b), authorization split (§5), the split (§6a) |

Status: **not started.** Work begins on the owner's explicit go. Nothing here authorises a commit, a push, a new GitHub repository or an `npm publish`: each needs its own go.

---

## 1. How to use this file

| Rule | How |
|---|---|
| Work top to bottom | Phases run in order. Inside a phase, tasks run in the order listed unless a task says it can run beside another |
| One task at a time | Finish a task (its "done when" is true, its scoped checks pass) before starting the next |
| Mark progress here | Set the task's status column: ⬜ not started, 🔄 in progress, ✅ done, ⏸ blocked (with the reason in a note under the phase) |
| Log every working day | `docs/history/PROGRESS-<date>.md`: what was done, what problem came up and how it was solved, and the exact commands run with their results |
| Track enhancements | Each finished part: ✅ its row in `enhancements.md` (🟡 when partly done). Rows are added when the part starts |
| Re-forecast | At the end of every phase, fill the actual days in §8 and re-forecast the remaining phases. A slip of more than 5 working days is reported the same day |
| Stop at every checkpoint | Each phase ends with a checkpoint: report to the owner (tables + plain-English summary) and **wait for the go** before the next phase |

---

## 2. Decisions already made (do not re-ask)

| # | Decision | Date |
|---|---|---|
| Q1 | Tenant boundary: `bindingRequired` for member-only tables, **derived from the rules**, overrides need a written reason | 2026-11-22 |
| Q2 | Field-level permissions: write the split-route rule down, build no engine | 2026-11-22 |
| Q3 | The security doctor runs on every push, every release (before the switch) and daily | 2026-11-22 |
| Q4 | `tenantId` stays in metrics, logs, traces and job records | 2026-11-22 |
| — | All packages: foundation, plumbing and full features (webhook, feature-flag, privacy, authorization's generic parts) | 2026-11-22 |
| — | Public scope from the start (working scope until P1) | 2026-11-22 |
| P2 | MIT license | 2026-11-23 |
| P3 | Short singular names, no `nest-` prefix: `webhook`, `feature-flag`, `api-key`, `rate-limit` | 2026-11-23 |
| P5 | Packages move to **their own repository** at the end (phase 7); this one may go private | 2026-11-23 |
| — | **Go** for standalone programs only: `security-doctor` now, a high-volume worker later. Everything that plugs into NestJS stays TypeScript | 2026-11-23 |
| — | Payment gateways: the payments base stays in the app; Billplz, CHIP and **HitPay** go in `@<scope>/payment-gateway`. HitPay is **not urgent**: built in phase 1b with the rest | 2026-11-24 |

**Deferred on purpose:** P1 (the real npm scope name) and P4 (the first publish) are decided after phase 6. Until then every package uses the working scope and `"private": true`.

**Still open, needed before phase 2:** O1, how import paths are rewritten (see §4.5 and §7). The estimates assume a codemod.

---

## 3. Summary

| Phase | What | Working days | Done by week (best – worst) |
|---|---|---|---|
| **0a** | Tenant isolation hardening (incl. the Go doctor) | 17–23 | 4 – 5 |
| **0b** | Package tooling and rules | 5–7 | 5 – 6 |
| **1** | Pilot: `cache` | 2–3 | 5 – 7 |
| **1b** | `signature`, `payment-gateway` (Billplz, CHIP) + **HitPay** | 11–13 | 7 – 10 |
| **2** | Foundation: `core`, `database`, `rls` | 13–16 | 10 – 13 |
| **3** | Edges: `http`, `messaging`, `tenancy` | 11–14 | 12 – 16 |
| **4** | Plumbing: 7 packages | 14–18 | 15 – 19 |
| **5** | Features: `webhook`, `feature-flag`, `privacy` | 14–19 | 18 – 23 |
| **6** | `authorization` | 12–16 | 20 – 26 |
| **7** | Split into its own public repository | 6–9 | 21 – 28 |
| | **Total** | **105–138 days** | **≈ 21–28 weeks** |

| Case | Finish, starting Mon 2026-11-30, December holidays allowed for |
|---|---|
| Best | Mid-May 2027 |
| Likely | Early June 2027 |
| Worst | Late June 2027 |

**Assumptions behind the numbers:** one focused stream of work; the owner reviews at each checkpoint within a day; import rewrites by a codemod (O1); sizes measured on 2026-11-24 (about 53k lines move). Days are working days of real progress, not calendar days.

**The end state:** 21 public packages (`core`, `database`, `rls`, `http`, `messaging`, `tenancy`, `cache`, `idempotency`, `rate-limit`, `storage`, `encryption`, `audit`, `personal-data`, `api-key`, `signature`, `payment-gateway`, `webhook`, `feature-flag`, `privacy`, `authorization`, plus the public config package from 0b) and one Go program (`security-doctor`), in their own MIT repository, installed by this app from npm at one shared version.

---

## 4. Dos and don'ts (apply to every phase)

### 4.1 Process

| ✅ Do | ❌ Don't |
|---|---|
| Read `AGENTS.md`, `rules/00`, the rules the routing table names, and the plan section before each task | Start a task from memory of the plan alone |
| Check `git status` first and keep every pre-existing change of the owner's untouched | Revert, reformat or "tidy" files the task does not need |
| Stop at each phase checkpoint and wait for the go | Roll into the next phase because the last one went well |
| Ask when a decision is genuinely the owner's (a new exemption, a new dependency, a lint exception) | Invent a compromise between two rules; report the conflict instead |
| Work in-thread | Spawn subagents |
| Report with tables and a plain-English summary at the end | Hide a skipped step or a failing check; say `NOT VERIFIED` and why |
| Fix a bug a test exposes at once: root cause plus a regression test | Park a found bug for "after the move" |

### 4.2 Editing and commands

| ✅ Do | ❌ Don't |
|---|---|
| Make every file change with the Edit and Write tools, so it reads in the chat | Write files through `sed -i`, heredocs, `tee`, or Python/Node scripts (a codemod needs the owner's OK, O1) |
| Let test, build and lint output print live | Redirect output to a file or pipe it through `tail`, `head` or `grep` |
| Create fresh output folders when something must be redone | `rm -rf` anything, even scratch folders |
| Use `tsrs` for typechecks | Swap in `tsc` because `tsrs` is missing; add the dependency instead |

### 4.3 Code

| ✅ Do | ❌ Don't |
|---|---|
| Zod at every boundary; destructuring and named regex groups | `any`, `unknown`, `never` (outside exhaustiveness), `z.any()`, `z.unknown()`, casts, `as const`, runtime `typeof` / `Array.isArray` checks, numeric-literal array indices |
| Explicit return types and access modifiers; named constants with a reason | Magic numbers or unexplained constants |
| Generics that carry real type information | Speculative abstractions "for later" |
| Fix upgrade breakage at the root | Downgrade a dependency, or `pnpm patch` one |
| The one approved lint exception (`signature-pad.tsx`) stays the only one | Lint suppressions, relaxed config, ignore patterns |

### 4.4 Database and security

| ✅ Do | ❌ Don't |
|---|---|
| Change security only in `apps/api/prisma/security/*.ts`, then `db:generate-security` | Hand-edit `prisma/rls/*.sql` |
| Generated migrations from `schema.prisma` (`db:migrate:create`); hand SQL only for PostgreSQL features Prisma can't express (ADR 078) | Hand-write a migration Prisma could generate |
| Seed every new table and column (the development scenario and the two-tenant fixture) | Leave a column empty in seeds |
| Run database tests on the throwaway databases `ci:local` and the e2e setup create | Run `db:reset`, `db:seed` or `db:migrate` on the dev database (the owner does that); the dev database holds the owner's real GitHub link |
| Take a new dated security snapshot when the baseline must change | Edit a security baseline JSON |
| Fix a cross-tenant failure at the owning layer (a route, a system operation with a registry scope) | Exempt a table, widen a policy or use `--allow-policy-drops` to make a test pass |
| Treat secrets (HitPay sandbox keys, tokens) through a private secret prompt | Ask for or paste a secret in chat; log one |

### 4.5 Packages (phases 0b–7)

| ✅ Do | ❌ Don't |
|---|---|
| Follow R1–R14 (packages plan §3) on every package | Import `@workspace/*` from a public package (R1), or anything from `apps/*` (R2) |
| Keep every move a **pure move** (R12): behaviour, OpenAPI document, `db:security-snapshot --compare` and test assertions identical before and after | Improve, rename or fix behaviour inside a move; do it as its own change afterwards |
| Rewrite every import to the new path in the same change | Leave re-export shims behind; a shim becomes a permanent second name |
| Reach the database through structural delegate ports (R3), proven by the app's typecheck | Import the generated Prisma client in a package, or cast to make a port fit |
| Ship models as fragments merged by `db:schema` (R4); ship policies, permissions and seed builders with the package (R5, R6, R10) | Leave a package's tables without their RLS entries or seeds |
| Take options through `forRoot()` / `forRootAsync()`, validated by zod (R7) | Read `process.env` in a package |
| Peer-depend on NestJS, Prisma, zod and pg (R9) | Bundle a second copy of any of them |
| Unit tests in the package's `__tests__/`, above 95% on all four metrics, untested files counted (R11) | Lower a threshold, or count on `apps/api` e2e for a package's unit coverage |
| Keep every package `"private": true` under the working scope | Publish, create the npm organisation or the new GitHub repository without the owner's go |
| Keep product rules (catalogue content, role templates, stores, tills, rewards) in the app | Name a product resource, role or tenant role inside a package (the authorization grep test fails) |

### 4.6 Tests

| ✅ Do | ❌ Don't |
|---|---|
| Tests in a `__tests__/` folder beside the code. **Only Go** uses `_test.go` beside the code | Colocate TypeScript tests or put them in `tests/` |
| Cover every written behaviour, small helpers included | Skip, focus or weaken a test; mock away the behaviour under test |
| Root-cause any flaky test until `ci:local` passes | Retry a flake into green |
| Scoped checks while working (the affected unit tests, `db:check-security`, the RLS e2e specs) | Run `ci:local` after every task |
| The full gate **once per phase**, at its checkpoint | Report a phase done before the gate is green |

The gate, from the repository root, after the phase's last edit:

```bash
pnpm run format
pnpm run lint
pnpm run typecheck
pnpm run test
pnpm run test:e2e
pnpm run ci:local
```

With the owner's dev servers on 8080/3000/3001, run `ci:local --skip-e2e`, then `--e2e-only`; the browser stage is then `NOT VERIFIED`.

### 4.7 Go (`security-doctor` and later Go programs)

| ✅ Do | ❌ Don't |
|---|---|
| Its own Go module; `go.mod` pins the Go version and `toolchain`; standard library plus `pgx` | Add a Go dependency without a reason written in its README |
| Read what "correct" means from `prisma/rls/manifest.json` | Re-declare roles, privileges or policies in Go |
| Wrap and return errors; explicit exit codes 0/1/2 | `interface{}` / `any`, unchecked type assertions, `panic` for control flow |
| `gofmt`, `golangci-lint`, `go vet`, `go test -cover` (95% statements) through the pnpm gate | A Go check that only runs by hand |
| Credentials only from `DATABASE_URL` | A `--url` or password flag (shell history, process list) |
| Keep it read-only | Let the doctor write, migrate or seed anything |

---

## 5. Phases

Each phase lists: goal, entry condition, tasks, phase-specific dos and don'ts, and the checkpoint.

### Phase 0a — tenant isolation hardening (17–23 days)

**Goal.** A second, independent tenant lock in the database, tests that cannot pass by proving nothing, and a Go doctor that checks the deployed database on every push, release and day.

**Entry.** The owner's go. Clean understanding of `git status`.

| ID | Task | Main files | Days | Done when | Status |
|---|---|---|---|---|---|
| 0a-E1 | Count tenant B rows per tenant table in the read sweep; zero rows fails unless listed in `NO_TENANT_B_ROWS` with a reason | `apps/api/e2e/rls/cross-tenant-isolation.e2e-spec.ts` | 0.5–1 | A table without B rows is named in the failure | ⬜ |
| 0a-E2 | Seed tenant B rows (every column) in each table E1 names | `apps/api/e2e/support/two-tenant-fixture.ts` | 1 | E1 passes with an empty or justified `NO_TENANT_B_ROWS` | ⬜ |
| 0a-E3 | Insert sweep over every tenant table via `jsonb_populate_record`, expecting SQLSTATE `42501` exactly (a `23503`/`23505` fails) | same spec | 0.5–1 | Every tenant table refuses a cross-tenant insert with `42501` | ⬜ |
| 0a-E4 | Replace the 7 hand-written inserts with E3, keeping only what E3 can't check (store-scoped rows) | same spec | 0.5 | No assertion weakened | ⬜ |
| 0a-A1 | `tenantBoundary` per table in the declarations; a tenant table without one does not compile | `prisma/security/table-policies.ts`, `table-types.ts` | 1 | Typecheck fails on a missing boundary | ⬜ |
| 0a-A2 | Render the modes (`bound`, `boundOrPlatform`, `bindingRequired`, `{ column }`, `exempt` + reason) as `AS RESTRICTIVE` `*_tenant_boundary` policies | `prisma/security/generator/policy-rules.ts`, `generator/index.ts`, `__tests__/table-policies.spec.ts` | 1 | Generated SQL has one boundary per tenant table | ⬜ |
| 0a-A3 | Regenerate; snapshot compare shows only the new policies (about 49 more) | `prisma/rls/04-policies.sql` (generated) | 0.5 | `db:security-snapshot --compare` differs only by the boundaries | ⬜ |
| 0a-A4 | Mutation test: plant a `USING (true)` permissive policy on a throwaway database; the sweep still finds no leak while bound | new e2e spec | 0.5–1 | The guard is proven, not just present | ⬜ |
| 0a-A5 | Benchmark overhead under 10% on top of ADR 093's numbers; write ADR 098 (amends ADR 090) with its cover; update `adding-a-table.md`, `rls-coverage.md` | `db:security-benchmark`, `docs/adr/098-…` | 0.5–1 | ADR records the measured overhead | ⬜ |
| 0a-B1 | Boot proof: 4 new checks (no reachable superuser/BYPASSRLS role, no runtime-owned table, no TRUNCATE/REFERENCES/TRIGGER, boundary present) | `src/platform/infrastructure/database/runtime-role-proof.ts` + its spec | 1–2 | One failing-fact test per check plus the healthy case | ⬜ |
| 0a-B2 | `db:generate-security` writes `prisma/rls/manifest.json`; `db:check-security` compares it | `prisma/security/generator/manifest.ts` + test | 1 | Drift in the manifest fails the check | ⬜ |
| 0a-B3 | Go `security-doctor`: checks B.1–B.7, the read-only two-tenant probe, `--json`, exit codes 0/1/2, tests beside the code at 95% | `apps/security-doctor/` (`main.go`, `internal/checks`, `internal/probe`, `internal/manifest`, `internal/report`) | 3–4 | Each check fails on a deliberately broken throwaway database; healthy on a fresh one | ⬜ |
| 0a-B4 | Go joins the gate: `package.json` wraps gofmt/golangci-lint/go vet/go test; lint-staged and pre-commit gain `*.go`; parity test (boot proof vs doctor on every broken database) | `apps/security-doctor/package.json`, `packages/tooling` | 1 | `pnpm run lint/typecheck/test` run Go; parity test green | ⬜ |
| 0a-B5 | Deploy wiring: static Linux binary built in the release; `doctor` step after migrate + reference data, before the switch, with the runtime login; daily server timer with an alert; runbook | `packages/tooling/src/deploy/deploy-plan.ts` (+ test), `release-cli.ts`, `docs/technical/operations/digitalocean-deployment.md`, `docs/runbooks/` | 1 | A broken database stops a release in the deploy-plan test | ⬜ |
| 0a-D1 | Job log lines carry the tenant from the **verified** `TenantJobContext` | `src/platform/infrastructure/jobs/` + test | 0.5 | Test proves it | ⬜ |
| 0a-D2 | Inbox handlers and the analytics consumer log the event's tenant | `packages/messaging/src/inbox/`, `apps/analytics-consumer/src/` + tests | 0.5 | Tests prove it | ⬜ |
| 0a-D3 | ADR 069 amended with the tenant-in-observability rules (typed column, id not name, index, per-tenant series limit, no person as a dimension, platform-only, filled from context) | `docs/adr/069-…` | 0.5 | Rules in the ADR | ⬜ |
| 0a-D4 | Redaction never strips `tenantId`; `tenantSlug` not logged where the id is enough | `src/platform/infrastructure/nest-logging/__tests__/` | 0.5 | Test green | ⬜ |
| 0a-A6 | `bindingRequired` derived from rule kinds (public, owner/customer, member/permission, system); run the full e2e; fix each failing route or give a `bound` override with a reason | `generator/policy-rules.ts`, `table-policies.ts`, failing routes | 3–5 | Full e2e green; every override listed with its reason; A3–A5 checks repeated | ⬜ |
| 0a-C1 | Split-route rule in `rules/10`; review check in `rules/33`; `viewerCapabilities` documented as the pattern | `rules/10-…`, `rules/33-…` | 0.5 | Rule text merged | ⬜ |

**Order inside 0a:** E → A1–A5 → B1–B5 → D (may run beside B) → A6 → C1.

| ✅ Do (0a) | ❌ Don't (0a) |
|---|---|
| Change policies only after part E's tests bite | Start part A before E is green |
| Treat an e2e failure after the boundary as a real cross-tenant path to fix | Exempt a table to get green |
| Production probe: counts and ids only, inconclusive is a warning in production and a failure in CI | Print row content from the probe |
| Run the doctor against the dev database read-only, as a smoke check | Let anything in 0a write to the dev database |

**Checkpoint 0a.** Full gate green. Report: boundaries added, overrides and reasons, benchmark numbers, doctor findings on dev, ADR 098. Wait for the go.

---

### Phase 0b — package tooling and rules (5–7 days)

**Goal.** Every rule in R1–R14 is enforced by a tool before anything moves.

**Entry.** Checkpoint 0a approved.

| ID | Task | Main files | Days | Done when | Status |
|---|---|---|---|---|---|
| 0b-1 | Pick the working scope; `"private": true`; MIT `LICENSE`; Changesets with fixed versioning (one version for all) | root `package.json`, `.changeset/` | 1 | `pnpm changeset` works; nothing publishable | ⬜ |
| 0b-2 | A **public config package** (tsconfig + oxlint presets) so public packages never depend on `@workspace/typescript-config` / `@workspace/oxlint-config` (R14) | `packages/<config>/` | 0.5 | A sample package builds with it alone | ⬜ |
| 0b-3 | Package template: `pnpm tools scaffold-package <name>` (README in the `rules/14` shape, `src/`, `__tests__/`, `tsconfig.build.json`, vitest config with 95% thresholds, exports with the `development` condition like `packages/messaging`, `./contracts` entry option) | `packages/tooling/src/scaffold-package/` + tests | 1–1.5 | A scaffolded package passes the gate empty | ⬜ |
| 0b-4 | Lint boundaries: public packages can't import `@workspace/*` or `apps/*`, no cycles, R14 config only | `packages/oxlint-config/import-boundaries.js` + tests | 1 | A planted bad import fails lint | ⬜ |
| 0b-5 | `db:schema` merges `prisma/<package>.prisma` fragments into managed blocks; `--check` catches drift | `apps/api/prisma/engine/schema-engine.ts` + tests | 1–2 | A sample fragment round-trips; drift fails | ⬜ |
| 0b-6 | Spread-in points for a package's policy entries, system-operation registry entries, withheld privileges, change-capture list, catalogue resources and seed builders | `prisma/security/*.ts`, the catalogue, `prisma/seed/` | 1 | A sample package's entries reach the generated SQL and seeds | ⬜ |
| 0b-7 | Single-copy test: the API resolves exactly one NestJS and one Prisma | `apps/api` test | 0.5 | Test green | ⬜ |

| ✅ Do (0b) | ❌ Don't (0b) |
|---|---|
| Prove every tool with a deliberately bad sample, then delete the sample | Leave sample packages in the tree |
| Ask the owner before adding Changesets or any new dev dependency's licence/maintenance risk | Add a release workflow or npm token |

**Checkpoint 0b.** Full gate green. Show the template and a failing boundary example. Wait for the go.

---

### Phase 1 — pilot: `cache` (2–3 days)

**Goal.** Prove R1–R14 end to end on the smallest real piece.

| ID | Task | Moves from | Days | Done when | Status |
|---|---|---|---|---|---|
| 1-1 | Scaffold `cache`; move `cache` + `redis` (10 source files, about 1k lines) with their tests; `forRoot()` options validated by zod | `src/platform/infrastructure/cache`, `…/redis` | 1 | Package unit tests above 95% | ⬜ |
| 1-2 | Rewrite every import in the app to the package; no shim | all importers | 0.5–1 | Typecheck green, no old path left | ⬜ |
| 1-3 | Prove the pure move: OpenAPI identical, security snapshot identical, all tests unchanged and green; fix the template where it fell short | — | 0.5–1 | Diffs empty | ⬜ |

**Checkpoint 1.** Full gate green. Owner reviews the package shape (README, exports, options, tests) before it is repeated 20 times.

---

### Phase 1b — `signature`, `payment-gateway`, HitPay (11–13 days)

**Goal.** The gateway-specific code becomes framework-free and open-source ready, and HitPay is added. Details: packages plan §4b.

| ID | Task | Moves from / files | Days | Done when | Status |
|---|---|---|---|---|---|
| 1b-1 | `signature`: HMAC-SHA256 header, RSA-SHA256 header, Billplz `x_signature`, Standard Webhooks, Twilio; no dependencies | `contexts/webhooks/inbound/domain/signatures/` | 2 | Webhook context imports it; tests above 95% | ⬜ |
| 1b-2 | `payment-gateway` (pure move): the port with its own status and currency schemas, `ProviderHttp`, `PaymentGatewayError`, money helper, `./billplz`, `./chip`, `./testing` (fake); each adapter gains `verifyCallback` and `callbackEnvelope`; the app's registry and callback reception wrap them; `packages/shared` payments schemas import the package's | `contexts/payments/infrastructure/providers/`, `payment-provider.port.ts`, the Billplz/CHIP/fake profiles in `provider-profiles.ts` | 3 | Callbacks, OpenAPI, stored delivery ids identical; adapters import nothing from `contexts/` | ⬜ |
| 1b-3 | HitPay adapter: form-encoded create, decimal amounts via the money helper, `X-BUSINESS-API-KEY` + `X-Requested-With`, sandbox/production URLs, `hitpay-signature` HMAC hex check, delivery id `id:status:updated_at`, status mapping, refund through the succeeded charge's id, 429 as retryable; tests from recorded sandbox payloads | `packages/payment-gateway/src/hitpay/` | 3–4 | Every status and refund path tested | ⬜ |
| 1b-4 | App wiring: `HITPAY` in `PaymentProviderNameSchema` (refundable: yes), Prisma enums + generated migration, seeds, `HITPAY_API_KEY` / `HITPAY_SALT` / `HITPAY_SANDBOX` with the all-or-none rule and production guard, registry, `POST /payments/callbacks/hitpay`, merchant capability text, merchant and admin labels in every language file, ADR 020 amended, HitPay setup runbook (dashboard webhook registration, tunnel for local) | `packages/shared`, `schema.prisma`, `prisma/seed/`, `src/config/api-config/`, `contexts/payments/`, `apps/merchant`, `apps/admin`, `docs/` | 2–3 | Full payments e2e green with HitPay configured | ⬜ |
| 1b-5 | Sandbox run: checkout, callback through a tunnel, refund, reconciliation; confirm how dashboard refunds (`charge.updated`) can be tied to a payment request | HitPay sandbox (keys via a private secret prompt) | 1 | Report with results; anything unproven listed as `NOT VERIFIED` | ⬜ |

| ✅ Do (1b) | ❌ Don't (1b) |
|---|---|
| Finish 1b-2 as a pure move before writing HitPay | Mix HitPay into the move |
| Integer-only money conversion, tested at every boundary (0.01, 1.00, large amounts) | Use floating point for amounts |
| Validate every gateway answer with zod and fail closed | Mark anything paid on an answer that didn't parse or a signature that didn't verify |
| Keep the payments base (aggregate, routes, inbox, refund policy, UI) in the app | Move business rules into the package |

**Checkpoint 1b.** Full gate green, sandbox report. Wait for the go.

---

### Phase 2 — foundation: `core`, `database`, `rls` (13–16 days)

**Entry.** O1 decided (how imports are rewritten).

| ID | Task | Moves from | Days | Done when | Status |
|---|---|---|---|---|---|
| 2-1 | `core`: actor context, clock and unit-of-work ports, app errors, events, system-operation name machinery, aggregate root, domain event, the generic parts of `packages/shared` (error envelope, list query grammar, zod helpers); every context's imports rewritten (27–51 per context) | `src/platform/application` (41 files), `src/platform/domain` (9), parts of `packages/shared` | 4–5 | No context imports the old paths; pure-move diffs empty | ⬜ |
| 2-2 | `database`: tenant transaction, RLS context and pool, system-operation registry runtime, tenant context, correlation, base repository, soft delete and cascade, unique-violation mapping, list query translator, unit of work; **structural delegate ports**, proven by the app's typecheck | `src/prisma/` (14), `platform/infrastructure/persistence` (11), `…/unit-of-work` (6) | 5–6 | The app passes `tx.<model>` with no cast; e2e green | ⬜ |
| 2-3 | `rls`: the security generator, apply, check, explain, snapshot, benchmark and the manifest writer; CLI entries | `apps/api/prisma/security/` (32 files) | 4–5 | `db:generate-security` output byte-identical; doctor parity test still green | ⬜ |

| ✅ Do (2) | ❌ Don't (2) |
|---|---|
| Move `core` alone first and land it before `database` | Move two foundation packages in one change |
| Design each port as the exact delegate methods used, no more | A "generic repository" port wider than its callers need |
| Keep `TenantTransactionService` behaviour byte-for-byte (DB-005 green) | Touch transaction or RLS-setting order during the move |

**Checkpoint 2.** Full gate green, snapshot and OpenAPI unchanged. Wait for the go.

---

### Phase 3 — edges: `http`, `messaging`, `tenancy` (11–14 days)

| ID | Task | Moves from | Days | Done when | Status |
|---|---|---|---|---|---|
| 3-1 | `http`: global exception filter and envelope, validation, versioning, security guards and decorators, current actor, throttling, client info | `platform/presentation/http` (86 files) | 5–6 | OpenAPI byte-identical; guard and interceptor order unchanged | ⬜ |
| 3-2 | `messaging`: rename `@workspace/messaging`, absorb the outbox and jobs (signed tenant job context) | `packages/messaging`, `platform/infrastructure/outbox` (13), `…/jobs` (6) | 4–5 | Workers, analytics consumer and API all green | ⬜ |
| 3-3 | `tenancy` (mechanism only): `TenancyMode`, default-tenant boot check, tenant resolution, membership port | `platform/infrastructure/tenancy` (10) + mechanism parts | 2–3 | Tenant records, KYB, lifecycle, slugs still in `contexts/tenancy` | ⬜ |

| ✅ Do (3) | ❌ Don't (3) |
|---|---|
| Keep the HMAC job-context signing and verification unchanged, with its tests | Change a signed payload's shape during the move |
| Move only the tenancy mechanism | Move tenant business rules (KYB, lifecycle) |

**Checkpoint 3.** Full gate green. Wait for the go.

---

### Phase 4 — plumbing (14–18 days)

| ID | Package | Moves from | Days | Status |
|---|---|---|---|---|
| 4-1 | `idempotency` (ADR 061) | `platform/infrastructure/idempotency` (15) | 2 | ⬜ |
| 4-2 | `rate-limit` (ADR 071) | `platform/infrastructure/rate-limiting` (13) + `platform/application/rate-limiting` (1) | 2 | ⬜ |
| 4-3 | `storage` (S3, CDN invalidation) | `platform/infrastructure/storage` (29) | 3 | ⬜ |
| 4-4 | `encryption` (tenant key port; key records stay app tables through R3) | `platform/infrastructure/encryption` (9) | 2 | ⬜ |
| 4-5 | `personal-data` (export and erasure ports) | `platform/application/personal-data`, `platform/infrastructure/personal-data` (5) | 1 | ⬜ |
| 4-6 | `audit` (+ the generic half of `contexts/audit`, change-capture declarations; ADRs 025, 051, 078) | `platform/infrastructure/audit` (11), `contexts/audit` (27, part) | 3–4 | ⬜ |
| 4-7 | `api-key` (hashing, scopes, guard, principal; tills and terminals stay in `contexts/pos`) | `platform/presentation/http/security/api-keys` | 2 | ⬜ |

Each is done when: pure-move diffs are empty, package coverage above 95%, no old import path left.

| ✅ Do (4) | ❌ Don't (4) |
|---|---|
| One package per change, in the listed order | Batch several plumbing packages into one change |
| Keep the audit record complete for every state-changing request | Drop or reshape an audit field during the move |

**Checkpoint 4.** Full gate green. Wait for the go.

---

### Phase 5 — features: `webhook`, `feature-flag`, `privacy` (14–19 days)

Most of this phase is writing missing unit tests: `contexts/webhooks` has 8 test files for 82 source files today.

| ID | Package | Ships | Days | Status |
|---|---|---|---|---|
| 5-1 | `webhook` (inbound and outbound; uses `signature`) | Models `WebhookEndpoint`, `WebhookEvent`, `WebhookDelivery`, `ReceivedWebhook`; contracts; policies; seed builders; catalogue resources | 6–8 | ⬜ |
| 5-2 | `feature-flag` | Flag, override, group, exposure and experiment models; contracts; policies; seeds | 6–8 | ⬜ |
| 5-3 | `privacy` | `AccountErasure`; contracts; the erasure flow over the `personal-data` ports | 2–3 | ⬜ |

| ✅ Do (5) | ❌ Don't (5) |
|---|---|
| Keep the admin and merchant pages, the product's flag catalogue and which events the product emits in the app | Move UI or product catalogues into a package |
| `GithubWebhookSubscription` / `GithubWebhookDelivery` stay in `contexts/integrations-github`, using the package's inbound receiver | Move GitHub-specific tables |
| Contracts in a `./contracts` entry the mobile boundary accepts | Let a contracts entry import Node or NestJS code |

**Checkpoint 5.** Full gate green. Wait for the go.

---

### Phase 6 — `authorization` (12–16 days)

The most imported context (173 source files, about 10.8k lines). Split per packages plan §5.

| ID | Task | Days | Done when | Status |
|---|---|---|---|---|
| 6-1 | File-by-file split into "generic" and "product rule"; the guard test that greps the package for catalogue nouns, role templates and tenant roles | 3–4 | Split list reviewed by the owner; grep test in place | ⬜ |
| 6-2 | Move the decision engine (`access-decider`, `access-request`, `access-facts`, `allow-paths`), the generic policies (`rbac-escalation`, `separation-of-duties`, `protected-role-holder`, `permission-holders`), the aggregates and models (`Role`, `Permission`, `RolePermission`, `UserRole`, `UserPermission`, `ResourceAcl`, `PermissionAuditLog`, `SupportAccessGrant`) | 4–5 | Pure-move diffs empty | ⬜ |
| 6-3 | Move the generic commands, the kernel service with its cache and cross-instance invalidation (ADR 004), the RLS building blocks (into `rls`), and the CASL projection as `./ability` | 3–4 | Pure-move diffs empty | ⬜ |
| 6-4 | Fill unit-test gaps to 95% | 2–3 | Thresholds met | ⬜ |

**Stays in the app:** the catalogue's content, role templates, `tenant-access.policy.ts`, `MERCHANT_CAPABILITY_PERMISSION`, `store-scope.ts`, which route checks which verb, `capability-access.ts`, the admin role editor and merchant team pages.

| ✅ Do (6) | ❌ Don't (6) |
|---|---|
| Get the owner's review of the split list (6-1) before moving anything | Decide a borderline file alone |
| Keep deny-by-default and the four allow paths exactly (ADR 067) | Change a decision rule during the move |
| Keep the browser projection condition-free (ADR 091) | Add conditions to the CASL projection |

**Checkpoint 6.** Full gate green. Owner decides P1 (the scope name) here.

---

### Phase 7 — split into the packages repository (6–9 days)

Every step that creates something outside this machine waits for the owner's explicit go.

| ID | Task | Days | Done when | Status |
|---|---|---|---|---|
| 7-1 | New repository (private until P4), history kept with `git filter-repo` limited to the package folders, the config package and `apps/security-doctor` | 1 | History and tree verified on a fresh clone | ⬜ |
| 7-2 | Its own CI: format, lint, typecheck, unit tests with coverage, Go checks, and Postgres e2e through a small **example app** | 3–4 | CI green without this repository | ⬜ |
| 7-3 | Rename the working scope to the real one (P1) in one commit | 0.5 | No working-scope name left | ⬜ |
| 7-4 | This repository installs the packages at an exact version from the registry, deletes its copies, full gate green | 1–2 | Gate green against installed packages | ⬜ |
| 7-5 | Docs site for the packages, one page per package; the doctor as a downloadable binary and via `go install` | 1–1.5 | Site builds | ⬜ |
| 7-6 | **First publish** (P4), with provenance from the public repository | — | Only on the owner's go | ⬜ |

| ✅ Do (7) | ❌ Don't (7) |
|---|---|
| Verify the new repository on a fresh clone with CI-only setup | Trust the working tree |
| For a change touching both repositories later, a local `link:` override that is never committed | Mirror code one way, or keep a second source of truth |

**Checkpoint 7.** Both repositories green. Programme done.

---

## 6. What could stretch it

| Risk | Signal | Response | Extra days |
|---|---|---|---|
| A6 (`bindingRequired`) breaks many routes | More than ~10 e2e failures after switching it on | Fix routes one at a time at the owning layer; overrides only for genuine unbound reads, each with a reason | +3–5 |
| Missing unit tests in phases 5–6 | Package coverage far below 95% after the move | Write the tests; never lower a threshold | +5–10 |
| `database` ports need a second design pass | A port grows a method only one caller uses, or the app needs a cast to fit | Narrow the port to its callers; split it per aggregate | +2–3 |
| HitPay's sandbox differs from its docs | Payload or refund answer fails zod | Record the real payload, adjust the adapter, keep failing closed | +1–2 |
| O1: import rewrites must be done with the Edit tool, no codemod | The owner declines a codemod | Rewrite with Edit, package by package (largest in phase 2, `core`) | +5–8 |
| The tenant boundary adds more than 10% overhead | `db:security-benchmark` over budget | Check index use (B.5), the InitPlan form; report before going on | +1–3 |
| Unrelated work lands in this repository during the programme | Conflicts in moved files | Pause between phases, never mid-move; rebase the plan, not the move | varies |

---

## 7. Open items

| # | Question | Needed before | Recommendation |
|---|---|---|---|
| O1 | Import rewrites: a committed codemod tool in `packages/tooling` run through pnpm (faster, one reviewed tool), or the Edit tool file by file (follows the no-scripts-writing-files rule to the letter, slower) | Phase 1 (smallest use), essential by phase 2 | A codemod in `packages/tooling`, written with Write, with its own tests, run once per package; the diff is shown in the checkpoint report |
| P1 | The npm scope name | Phase 7 | Short, neutral, not a personal handle |
| P4 | First publish | Phase 7 | After both repositories are green |

---

## 8. Progress tracker

| Phase | Planned days | Actual days | Started | Finished | Status |
|---|---|---|---|---|---|
| 0a | 17–23 | | | | ⬜ |
| 0b | 5–7 | | | | ⬜ |
| 1 | 2–3 | | | | ⬜ |
| 1b | 11–13 | | | | ⬜ |
| 2 | 13–16 | | | | ⬜ |
| 3 | 11–14 | | | | ⬜ |
| 4 | 14–18 | | | | ⬜ |
| 5 | 14–19 | | | | ⬜ |
| 6 | 12–16 | | | | ⬜ |
| 7 | 6–9 | | | | ⬜ |

---

## 9. Out of scope (do not start these here)

| Item | Why |
|---|---|
| A field-level permission engine (CASL options 2 and 3) | Q2: rule written down instead; revisit only on the C.1.4 trigger |
| `@casl/prisma`, `prisma-rls` or any nestarc library as a dependency | Ideas borrowed, libraries not (tenant plan, sources table) |
| The high-volume Go worker | Written only when real load needs it (packages plan §4a) |
| HitPay `charge.updated` subscription | Only if the sandbox shows the charge names its payment request (1b-5) |
| Merchant-facing metrics charts | ADR 069 not built; tenant rules written down only (D3) |
| Publishing to npm, the npm organisation, the public repository | Each waits for the owner's explicit go |
