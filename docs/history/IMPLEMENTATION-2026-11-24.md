# Implementation — tenant isolation hardening, then the public packages (written 2026-11-24)

The working checklist for the whole programme, from the first test change to the packages living in their own public repository. It is the **what to do, in what order, and what never to do**. The two plans hold the reasoning and the detail behind each step, so read the matching plan section before starting a step:

| Plan | Covers |
|---|---|
| [PLAN-2026-11-22-tenant-isolation-hardening.md](PLAN-2026-11-22-tenant-isolation-hardening.md) | Phase 0a: parts E, A, B (incl. the Go doctor, B.7a), D, A.5, C.1 |
| [PLAN-2026-11-22-nest-packages.md](PLAN-2026-11-22-nest-packages.md) | Phases 0b–7: rules R1–R14 (§3), the packages (§4), Go programs (§4a), payment gateways and HitPay (§4b), authorization split (§5), the split (§6a) |

Status (2026-12-04): **phases 0a–4 done, 5 in progress (5-1 ✅, 5-2 🟡, 5-3 ✅), 3-1 🟡, 6 not started; phase 8 (round 2 extractions, §5 "Phase 8") planned and approved.** The owner has said to keep going without stopping at checkpoints until phase 8 is done and the full gate is green; each finished task is still logged here and in `PROGRESS-<date>.md`. Nothing here authorises a commit, a push, a new GitHub repository or an `npm publish`: each needs its own go.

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
| — | Phase 5/6 split: kits as generic as possible (stores take a scope port), super admin kept under its name, Prisma repositories stay in the app (ports move), fragments keep their relations, borderline authorization files generalised behind ports, 3-1's identity guards go to a new `@kit/identity` | 2026-12-04 |
| E1 | **Effect** (latest stable major, 4.x) at the vendor edge only: kits expose Effect programs **and** a Promise façade; the Nest app uses the façades; Effect's own HTTP client; Zod (not Effect Schema) for wire validation; tagged errors become `@kit/core` `DomainError`s at the façade; `@effect/vitest`; retry/timeout defaults overridable; ADR "Effect at the vendor edge" | 2026-12-04 |
| E2 | Lint: `never` allowed **only** in Effect type positions **only** in Effect kits (a scoped rule option, not a suppression); still no `as const` anywhere | 2026-12-04 |
| E3 | Payments: `@kit/payment-gateway` (port, money, errors, `./testing` with the fake and the contract suite) + `@kit/billplz`, `@kit/chip`, `@kit/hitpay`; the Billplz `x_signature` check moves from `@kit/signature` into `@kit/billplz`. **Not** a pure restructure: each provider package covers **everything its API offers** (refunds, FPX bank lists, recurring, …) | 2026-12-04 |
| E4 | Notifications: `@kit/email` + `@kit/resend`, `@kit/sms` + `@kit/twilio`, `@kit/push` + `@kit/fcm` + `@kit/apns` (same shape as payments). Product email templates stay in the app; the base layout and a "design your own template" starter move. Resend webhook verify and event mapping in the kit; per-recipient limits stay in the app | 2026-12-04 |
| E5 | Authentication: `@kit/identity`, `@kit/auth-session`, `@kit/password`, `@kit/mfa`, `@kit/passkeys`, **plus magic-link and social sign-in**, plus the **client side** (`@kit/api-client`). Libraries unchanged (`jsonwebtoken`, `bcrypt`, `otplib`, `@simplewebauthn/server`); Effect only for the breached-password HTTP call; `User` stays in the app schema. Impersonation, admin-panel sign-in, referee attribution, account provisioning and the user response assembler stay in the app | 2026-12-04 |
| E6 | Also extract: `@kit/outbox`, `@kit/cache`, `@kit/reports`, `@kit/github`, `@kit/pg-backup`, `@kit/jobs`, `@kit/transaction-log`, `@kit/health`, `@kit/api-client`, `@kit/logging`. `reference-data`, `files`, `saved-views` stay in the app | 2026-12-04 |
| E7 | Strict OOP/SOLID; every function documented (what, how to use, where to use, which principle) — retroactively for all earlier kit work too (§5 Phase 8, 8.B) | 2026-12-04 |
| E8 | No network calls to any provider this round: every provider test runs on scripted HTTP | 2026-12-04 |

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
| 0a-E1 | Count tenant B rows per tenant table in the read sweep; zero rows fails unless listed in `NO_TENANT_B_ROWS` with a reason | `apps/api/e2e/rls/cross-tenant-isolation.e2e-spec.ts` | 0.5–1 | A table without B rows is named in the failure | ✅ |
| 0a-E2 | Seed tenant B rows (every column) in each table E1 names | `apps/api/e2e/support/two-tenant-fixture.ts` | 1 | E1 passes with an empty or justified `NO_TENANT_B_ROWS` | ✅ |
| 0a-E3 | Insert sweep over every tenant table via `jsonb_populate_record`, expecting SQLSTATE `42501` exactly (a `23503`/`23505` fails) | same spec | 0.5–1 | Every tenant table refuses a cross-tenant insert with `42501` | ✅ |
| 0a-E4 | Replace the 7 hand-written inserts with E3, keeping only what E3 can't check (store-scoped rows) | same spec | 0.5 | No assertion weakened | ✅ |
| 0a-A1 | `tenantBoundary` per table in the declarations; a tenant table without one does not compile | `prisma/security/table-policies.ts`, `table-types.ts` | 1 | Typecheck fails on a missing boundary | ✅ |
| 0a-A2 | Render the modes (`bound`, `boundOrPlatform`, `bindingRequired`, `{ column }`, `exempt` + reason) as `AS RESTRICTIVE` `*_tenant_boundary` policies | `prisma/security/generator/policy-rules.ts`, `generator/index.ts`, `__tests__/table-policies.spec.ts` | 1 | Generated SQL has one boundary per tenant table | ✅ |
| 0a-A3 | Regenerate; snapshot compare shows only the new policies (about 49 more) | `prisma/rls/04-policies.sql` (generated) | 0.5 | `db:security-snapshot --compare` differs only by the boundaries | ✅ (compared with HEAD's generated SQL: +52, 0 removed) |
| 0a-A4 | Mutation test: plant a `USING (true)` permissive policy on a throwaway database; the sweep still finds no leak while bound | new e2e spec | 0.5–1 | The guard is proven, not just present | ✅ |
| 0a-A5 | Benchmark overhead under 10% on top of ADR 093's numbers; write ADR 098 (amends ADR 090) with its cover; update `adding-a-table.md`, `rls-coverage.md` | `db:security-benchmark`, `docs/adr/098-…` | 0.5–1 | ADR records the measured overhead | ✅ |
| 0a-B1 | Boot proof: 4 new checks (no reachable superuser/BYPASSRLS role, no runtime-owned table, no TRUNCATE/REFERENCES/TRIGGER, boundary present) | `src/platform/infrastructure/database/runtime-role-proof.ts` + its spec | 1–2 | One failing-fact test per check plus the healthy case | ✅ |
| 0a-B2 | `db:generate-security` writes `prisma/rls/manifest.json`; `db:check-security` compares it | `prisma/security/generator/manifest.ts` + test | 1 | Drift in the manifest fails the check | ✅ |
| 0a-B3 | Go `security-doctor`: checks B.1–B.7, the read-only two-tenant probe, `--json`, exit codes 0/1/2, tests beside the code at 95% | `apps/security-doctor/` (`main.go`, `internal/checks`, `internal/probe`, `internal/manifest`, `internal/report`) | 3–4 | Each check fails on a deliberately broken throwaway database; healthy on a fresh one | ✅ (100% coverage) |
| 0a-B4 | Go joins the gate: `package.json` wraps gofmt/golangci-lint/go vet/go test; lint-staged and pre-commit gain `*.go`; parity test (boot proof vs doctor on every broken database) | `apps/security-doctor/package.json`, `packages/tooling` | 1 | `pnpm run lint/typecheck/test` run Go; parity test green | ✅ |
| 0a-B5 | Deploy wiring: static Linux binary built in the release; `doctor` step after migrate + reference data, before the switch, with the runtime login; daily server timer with an alert; runbook | `packages/tooling/src/deploy/deploy-plan.ts` (+ test), `release-cli.ts`, `docs/technical/operations/digitalocean-deployment.md`, `docs/runbooks/` | 1 | A broken database stops a release in the deploy-plan test | 🟡 (daily timer fails its unit; the operations-alert hook is a follow-up) |
| 0a-D1 | Job log lines carry the tenant from the **verified** `TenantJobContext` | `src/platform/infrastructure/jobs/` + test | 0.5 | Test proves it | ✅ |
| 0a-D2 | Inbox handlers and the analytics consumer log the event's tenant | `packages/messaging/src/inbox/`, `apps/analytics-consumer/src/` + tests | 0.5 | Tests prove it | ✅ |
| 0a-D3 | ADR 069 amended with the tenant-in-observability rules (typed column, id not name, index, per-tenant series limit, no person as a dimension, platform-only, filled from context) | `docs/adr/069-…` | 0.5 | Rules in the ADR | ✅ (local; Notion source to update) |
| 0a-D4 | Redaction never strips `tenantId`; `tenantSlug` not logged where the id is enough | `src/platform/infrastructure/nest-logging/__tests__/` | 0.5 | Test green | ✅ |
| 0a-A6 | `bindingRequired` derived from rule kinds (public, owner/customer, member/permission, system); run the full e2e; fix each failing route or give a `bound` override with a reason | `generator/policy-rules.ts`, `table-policies.ts`, failing routes | 3–5 | Full e2e green; every override listed with its reason; A3–A5 checks repeated | ✅ (no override needed) |
| 0a-C1 | Split-route rule in `rules/10`; review check in `rules/33`; `viewerCapabilities` documented as the pattern | `rules/10-…`, `rules/33-…` | 0.5 | Rule text merged | ✅ |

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
| 0b-1 | Pick the working scope; `"private": true`; MIT `LICENSE`; Changesets with fixed versioning (one version for all) | root `package.json`, `.changeset/` | 1 | `pnpm changeset` works; nothing publishable | ✅ (`@kit/`) |
| 0b-2 | A **public config package** (tsconfig + oxlint presets) so public packages never depend on `@workspace/typescript-config` / `@workspace/oxlint-config` (R14) | `packages/<config>/` | 0.5 | A sample package builds with it alone | ✅ (`@kit/config`) |
| 0b-3 | Package template: `pnpm tools scaffold-package <name>` (README in the `rules/14` shape, `src/`, `__tests__/`, `tsconfig.build.json`, vitest config with 95% thresholds, exports with the `development` condition like `packages/messaging`, `./contracts` entry option) | `packages/tooling/src/scaffold-package/` + tests | 1–1.5 | A scaffolded package passes the gate empty | ✅ (thresholds 100%) |
| 0b-4 | Lint boundaries: public packages can't import `@workspace/*` or `apps/*`, no cycles, R14 config only | `packages/oxlint-config/import-boundaries.js` + tests | 1 | A planted bad import fails lint | ✅ (lint in `@kit/config/oxlint/package`; manifest/config/cycle checks in `packages/tooling/src/public-packages`) |
| 0b-5 | `db:schema` merges `prisma/<package>.prisma` fragments into managed blocks; `--check` catches drift | `apps/api/prisma/engine/schema-engine.ts` + tests | 1–2 | A sample fragment round-trips; drift fails | ✅ |
| 0b-6 | Spread-in points for a package's policy entries, system-operation registry entries, withheld privileges, change-capture list, catalogue resources and seed builders | `prisma/security/*.ts`, the catalogue, `prisma/seed/` | 1 | A sample package's entries reach the generated SQL and seeds | 🟡 (`combineDeclarations`, proven to the SQL; wired into each declaration with the first table-owning package, phase 5, not before: no package owns a table yet, so wiring now would be speculative) |
| 0b-7 | Single-copy test: the API resolves exactly one NestJS and one Prisma | `apps/api` test | 0.5 | Test green | ✅ |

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
| 1-1 | Scaffold `cache`; move `cache` + `redis` (10 source files, about 1k lines) with their tests; `forRoot()` options validated by zod | `src/platform/infrastructure/cache`, `…/redis` | 1 | Package unit tests above 95% | ⏸ re-planned after phase 2: `cache` imports `@workspace/messaging`, `@workspace/shared`, the app config, the app-cache port (`core`), AES-GCM (`encryption`) and the health types (`http`); the pilot became `signature` (1b-1), see PROGRESS-2026-12-03 |
| 1-2 | Rewrite every import in the app to the package; no shim | all importers | 0.5–1 | Typecheck green, no old path left | ⬜ |
| 1-3 | Prove the pure move: OpenAPI identical, security snapshot identical, all tests unchanged and green; fix the template where it fell short | — | 0.5–1 | Diffs empty | ⬜ |

**Checkpoint 1.** Full gate green. Owner reviews the package shape (README, exports, options, tests) before it is repeated 20 times.

---

### Phase 1b — `signature`, `payment-gateway`, HitPay (11–13 days)

**Goal.** The gateway-specific code becomes framework-free and open-source ready, and HitPay is added. Details: packages plan §4b.

| ID | Task | Moves from / files | Days | Done when | Status |
|---|---|---|---|---|---|
| 1b-1 | `signature`: HMAC-SHA256 header, RSA-SHA256 header, Billplz `x_signature`, Standard Webhooks, Twilio; no dependencies | `contexts/webhooks/inbound/domain/signatures/` | 2 | Webhook context imports it; tests above 95% | ✅ (the pilot; 100%, 34 importers, no shim) |
| 1b-2 | `payment-gateway` (pure move): the port with its own status and currency schemas, `ProviderHttp`, `PaymentGatewayError`, money helper, `./billplz`, `./chip`, `./testing` (fake); each adapter gains `verifyCallback` and `callbackEnvelope`; the app's registry and callback reception wrap them; `packages/shared` payments schemas import the package's | `contexts/payments/infrastructure/providers/`, `payment-provider.port.ts`, the Billplz/CHIP/fake profiles in `provider-profiles.ts` | 3 | Callbacks, OpenAPI, stored delivery ids identical; adapters import nothing from `contexts/` | ✅ (2026-12-03; 64 tests, 100%; callback profiles moved to the payments context) |
| 1b-3 | HitPay adapter: form-encoded create, decimal amounts via the money helper, `X-BUSINESS-API-KEY` + `X-Requested-With`, sandbox/production URLs, `hitpay-signature` HMAC hex check, delivery id `id:status:updated_at`, status mapping, refund through the succeeded charge's id, 429 as retryable; tests from recorded sandbox payloads | `packages/payment-gateway/src/hitpay/` | 3–4 | Every status and refund path tested | ✅ (from the API reference's payloads; dashboard-registered webhook, endpoint salt) |
| 1b-4 | App wiring: `HITPAY` in `PaymentProviderNameSchema` (refundable: yes), Prisma enums + generated migration, seeds, `HITPAY_API_KEY` / `HITPAY_SALT` / `HITPAY_SANDBOX` with the all-or-none rule and production guard, registry, `POST /payments/callbacks/hitpay`, merchant capability text, merchant and admin labels in every language file, ADR 020 amended, HitPay setup runbook (dashboard webhook registration, tunnel for local) | `packages/shared`, `schema.prisma`, `prisma/seed/`, `src/config/api-config/`, `contexts/payments/`, `apps/merchant`, `apps/admin`, `docs/` | 2–3 | Full payments e2e green with HitPay configured | ✅ (gate green; the e2e runs without HitPay keys — configuring it in e2e needs a sandbox key) |
| 1b-5 | Sandbox run: checkout, callback through a tunnel, refund, reconciliation; confirm how dashboard refunds (`charge.updated`) can be tied to a payment request | HitPay sandbox (keys via a private secret prompt) | 1 | Report with results; anything unproven listed as `NOT VERIFIED` | 🟡 Sandbox key works: a MYR checkout was created and read back as PENDING through the adapter, and a refund of an unpaid request was refused cleanly. Every HitPay event is now routed: payment requests and their charges update the payment, a dashboard refund arrives via `charge.updated`, and other events are recorded as IGNORED and answered 200. Left: the sandbox account's payment method ("Not ready to accept payment"), then a paid checkout, the webhook and a refund (owner's dashboard and browser) |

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
| 2-1 | `core`: actor context, clock and unit-of-work ports, app errors, events, system-operation name machinery, aggregate root, domain event, the generic parts of `packages/shared` (error envelope, list query grammar, zod helpers); every context's imports rewritten (27–51 per context) | `src/platform/application` (41 files), `src/platform/domain` (9), parts of `packages/shared` | 4–5 | No context imports the old paths; pure-move diffs empty | ✅ (round 3: the actor model, `UnitOfWork`, `DomainError`, `AppError` + HTTP status helpers, `SystemCommandRunner` + its 3 ports are generic over the product's catalogue, bound once in the app; `./contracts` gained the envelopes, list-query grammar, `DataValue`, runtime narrowing; 100%. The integration-event mapper stays: it maps to the product's `PlatformEventInput`) |
| 2-2 | `database`: tenant transaction, RLS context and pool, system-operation registry runtime, tenant context, correlation, base repository, soft delete and cascade, unique-violation mapping, list query translator, unit of work; **structural delegate ports**, proven by the app's typecheck | `src/prisma/` (14), `platform/infrastructure/persistence` (11), `…/unit-of-work` (6) | 5–6 | The app passes `tx.<model>` with no cast; e2e green | 🟡 (rounds 3–4: `@kit/database` holds:
- the RLS context (`defineRlsContext`), the session variables and `RlsPool`;
- `TenantTransactionRunner`: `TenantTransactionService` is now its Nest subclass, and Prisma's client fits the structural ports with no cast;
- `BaseRepository`, generic over the root and transaction clients, with the cascade;
- the list pager, keyset, order and filter translators, the persistence errors and minor units.

All at 100%. Left in the app by design: the registry, `isUniqueViolationOf` (reads Prisma's error class), `readTransactionCorrelationId` and the Prisma unit of work (they map the product's actor and correlation id)) |
| 2-3 | `rls`: the security generator, apply, check, explain, snapshot, benchmark and the manifest writer; CLI entries | `apps/api/prisma/security/` (32 files) | 4–5 | `db:generate-security` output byte-identical; doctor parity test still green | ✅ (round 5: `@kit/rls` holds the renderer (roles, functions, triggers, policies, grants), the RESTRICTIVE tenant boundary, the manifest writer, the system-operation scopes, the apply plan and transactional runner, withheld privileges, row audit, the schema and SQL-reference checks; 100%. `db:check-security`: committed SQL unchanged. The product's roles, rule catalogue, table policies, capture manifest and `explain` stay in the app) |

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
| 3-1 | `http`: global exception filter and envelope, validation, versioning, security guards and decorators, current actor, throttling, client info | `platform/presentation/http` (86 files) | 5–6 | OpenAPI byte-identical; guard and interceptor order unchanged | 🟡 (round 5, second slice: the zod validation pipe (Ajv + zod engines), the request decorators (`ZodBody`/`ZodQuery`/`ZodListQuery`/`ZodParams`/`ZodParam`), the response decorators and contracts (`ZodResponse`/`ZodPaginatedResponse`/`ZodRawResponse`/`ZodFileResponse`), the error-envelope Swagger DTO and the response-envelope interceptor (correlation id through a port) moved by `git mv`; the codemod rewrote 215 imports; the contract-specific pipe tests stay in the app (`zod-validation.pipe.contracts.spec.ts`); kit 100% (324 / 204 / 71 / 283); OpenAPI identity is checked by `e2e/openapi-artifact.e2e-spec.ts` in the gate. Left in the app, by design or for phase 6: the exception filter and the domain-error → status table (product error codes, logging, audit), API versions (the product's version list), the RLS interceptor, and the security guards, decorators, cookies and throttling (they are the authorization / identity edge, moved with phase 6). First slice: `@kit/http` holds the routed path, the event-stream detection, closing signal (now a module) and shutdown interceptor, the slow-request interceptor, the bracket-query pipe, nullable folding, `SkipEnvelope`, `ApiEventStreamResponse` and the zod → OpenAPI converter; 100%. Left: the Zod validation pipe and request/response decorators (tied to the contract catalogue), the envelope interceptor, the exception filter and error mapping, versioning, the guards, cookies and throttling) |
| 3-2 | `messaging`: rename `@workspace/messaging`, absorb the outbox and jobs (signed tenant job context) | `packages/messaging`, `platform/infrastructure/outbox` (13), `…/jobs` (6) | 4–5 | Workers, analytics consumer and API all green | ✅ (round 5: `@workspace/messaging` is now `@kit/messaging` (MIT, kit lint, NestJS optional peer, 100%); its analytics inbox (product events, flag projections) became the app's own `@workspace/analytics-inbox`; the kit gained the generic outbox dispatcher, the maintenance scheduler and the signed tenant job context. The platform-event catalogue, retry numbers, outbox store and email relay stay in the app) |
| 3-3 | `tenancy` (mechanism only): `TenancyMode`, default-tenant boot check, tenant resolution, membership port | `platform/infrastructure/tenancy` (10) + mechanism parts | 2–3 | Tenant records, KYB, lifecycle, slugs still in `contexts/tenancy` | ✅ (round 5: `@kit/tenancy`: `TenancyModeSchema` (`./contracts`, shared re-exports it), the route and fixed tenant sources, the served-tenant policy and provisioning gate, the boot check, the machine-credential selector rule; 100%. The Nest classes are thin subclasses; the lifecycle rule, the cached and Prisma lookups stay in the app) |

| ✅ Do (3) | ❌ Don't (3) |
|---|---|
| Keep the HMAC job-context signing and verification unchanged, with its tests | Change a signed payload's shape during the move |
| Move only the tenancy mechanism | Move tenant business rules (KYB, lifecycle) |

**Checkpoint 3.** Full gate green. Wait for the go.

---

### Phase 4 — plumbing (14–18 days)

| ID | Package | Moves from | Days | Status |
|---|---|---|---|---|
| 4-1 | `idempotency` (ADR 061) | `platform/infrastructure/idempotency` (15) | 2 | ✅ (round 5: `@kit/idempotency`: the key schema, canonical fingerprint (digest unchanged, pinned by a test), body rule, scope builder, the lease-and-replay ledger over store and lock ports, Postgres advisory locks, the errors; `./contracts` holds the header names (shared re-exports `IDEMPOTENCY_KEY_HEADER`); 100%. The app keeps the Prisma store, timings, the scope's principal/tenant naming, the interceptor and retention; its files are thin bindings so no import path changed) |
| 4-2 | `rate-limit` (ADR 071) | `platform/infrastructure/rate-limiting` (13) + `platform/application/rate-limiting` (1) | 2 | ✅ engine moved (8 files, 100%); round 5: the policy registry (with the limit descriptions) and the refusal log (masked subjects, HMAC subject references, capped Redis stream; options + log port, no config) moved by `git mv` with their tests; kit 100% (240 / 111 / 54 / 236). Stay in the app by design: tenant overrides (tenant table + the app cache), exemptions (deployment config, load-test keys) and the Nest throttler storage (HTTP binding) |
| 4-3 | `storage` (S3, CDN invalidation) | `platform/infrastructure/storage` (29) | 3 | ✅ (round 5: `@kit/storage` (git mv, history kept): the object-storage, public-delivery, CDN, malware-scanner and image ports (media types are plain strings; the product's allowlist applies before storage), the no-op CDN and scanner, stream/checksum/file-name/Postgres-text/ZIP helpers; `./s3` (S3 + CloudFront), `./firebase` (options, no config), `./sharp`, each SDK an optional peer; `./contracts` holds the provider and locator (shared re-exports them); 100%. The local driver (bound to the API's file routes, parses the MIME type into its token), magic-byte rule, category paths, factories and module stay in the app) |
| 4-4 | `encryption` (tenant key port; key records stay app tables through R3) | `platform/infrastructure/encryption` (9) | 2 | ✅ engine moved (AES-GCM, port, local provider; 100%); round 5: the re-wrap to the current KEK (`rewrapDataKeys` over a `WrappedKeyStore` port: paging, unwrap/re-wrap outside transactions, compare-and-swap, per-key failures) moved; kit 100% (91 / 31 / 21 / 89). Stay in the app by design (packages plan R3): the tenant key table and its repository, provisioning, the SuperAdmin check and audit rows inside each swap, the provider factory (deployment config) and the CLI |
| 4-5 | `personal-data` (export and erasure ports) | `platform/application/personal-data`, `platform/infrastructure/personal-data` (5) | 1 | ✅ (round 5: `@kit/personal-data`: the export and erasure registries, generic over subject, section and gateway, plus `rowsToJson` / `epochOrNullJson`; 100%. The app binds them once (subject, `PersonalDataSectionNameSchema`, identity's gateway message); `readAsPerson` (RLS) and the erasure helpers stay in the app) |
| 4-6 | `audit` (+ the generic half of `contexts/audit`, change-capture declarations; ADRs 025, 051, 078) | `platform/infrastructure/audit` (11), `contexts/audit` (27, part) | 3–4 | ✅ (round 5: `@kit/audit` (git mv, history kept): secret redaction (log data, URLs, pino paths), the personal-data mask policy (the data-change capture trigger is generated from it; `db:check-security` unchanged, `tooling.config.ts` now watches it), the bounded error detail (message reader injectable), and `./contracts` with the request-facts contract (shared re-exports it); 100% (103 / 50 / 24 / 100). The row-audit SQL builder already lives in `@kit/rls`. Stay in the app by design: the `AuditLog` table, the request-entry builder (request context, IP and device facts), the trail service, interceptor, transaction log and the `contexts/audit` read side (product screens)) |
| 4-7 | `api-key` (hashing, scopes, guard, principal; tills and terminals stay in `contexts/pos`) | `platform/presentation/http/security/api-keys` | 2 | ✅ (round 5: `@kit/api-key`: `issueApiKey` / `hashApiKey` (same SHA-256 the stored keys use), `extractApiKey` / `isJwtShapedToken`, and `authenticateApiKey` over ordered verifiers and allowed scopes, answering an outcome; 100%. The guard maps outcomes to its unchanged error bodies; the request context, tenancy rule, till and merchant actor stay in the app) |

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
| 5-1 | `webhook` (inbound and outbound; uses `signature`) | Models `WebhookEndpoint`, `WebhookEvent`, `WebhookDelivery`, `ReceivedWebhook`; contracts; policies; seed builders; catalogue resources | 6–8 | ✅ (round 6: `@kit/webhook` 100% (318 / 125 / 70 / 307): contracts, the endpoint aggregate generic over the product's event catalogue, the delivery engine, inbound receiver, kept headers, policies, seeds, the model fragment; zero SQL change) |
| 5-2 | `feature-flag` | Flag, override, group, exposure and experiment models; contracts; policies; seeds | 6–8 | 🟡 (round 6: bucketing + the model fragment (10 models, 5 enums) moved, 100%. Left: the generic rule engine, rollout, contracts, security declarations, seeds, the app's evaluator binding — task 8-2) → ✅ 2026-12-04 (task 8-2) |
| 5-3 | `privacy` | `AccountErasure`; contracts; the erasure flow over the `personal-data` ports | 2–3 | ✅ (round 6: `@kit/privacy` 100% (117 / 34 / 21 / 115): contracts, the erasure service and store port, the personal-data export, security, seeds, the fragment) |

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

### Phase 8 — round 2: Effect at the vendor edge, providers, notifications, authentication, infrastructure (planned 2026-12-04)

Runs **before** phase 7 (the split), after the owner's answers of 2026-12-04 (decisions E1–E8 in §2). It also finishes 5-2, 3-1 and phase 6, in the order below.

#### 8.0 End goals

| # | Goal | Measured by |
|---|---|---|
| G1 | Every reusable piece the owner listed is its own `@kit/*` package: MIT, private, kit lint, `development` export condition, README, changeset, registered everywhere a kit is registered | The registration checklist (8.C step 12) holds for each; the boundary lint passes |
| G2 | Vendor-facing kits (payments, email, SMS, push, social sign-in, breached passwords, GitHub) are written in **Effect** inside, with a **Promise façade** outside; the Nest app only ever calls the façade | No `effect` import under `apps/` outside the façade bindings' module wiring; ADR "Effect at the vendor edge" |
| G3 | Each provider package covers **everything its provider's API offers** (E3, E4), typed end to end, validated by Zod | A capability table per package (8.D) with every row ✅ and a scripted-HTTP test per operation |
| G4 | Authentication works as 5 packages + magic link + social sign-in + the client side, and the product's sign-in pages (web, admin, merchant, mobile) use them | Browser e2e (web/admin/merchant) and mobile unit tests for each sign-in path |
| G5 | Strict OOP/SOLID; **every function and class in every kit** carries the documentation block of 8.B; the app files this programme touched do too | `pnpm tools docs:check` (new, 8-0c) passes for every kit and for the listed app files |
| G6 | 100% statements, branches, functions and lines in every workspace that is held at 100% today and every new package | `pnpm run test` thresholds; final report tables |
| G7 | The full gate is green: `format → lint → typecheck → test → test:e2e → ci:local` | Final run, commands and results in `PROGRESS-<date>.md` |
| G8 | `pnpm dev` starts without waiting for every kit build | Measured start-up before and after in 8-0a |

#### 8.A Effect rules (decisions E1, E2)

| ✅ Do | ❌ Don't |
|---|---|
| `effect` **4.x** (4.2.0 at planning time) with `@effect/platform-node` for the Node HTTP client layer and `@effect/vitest` for tests | Effect 3.x, or `@effect/platform` 0.x (the 3.x line) |
| One small shared kit, **`@kit/effect`**: the façade runner (`runFacade`), the tagged-error → `DomainError` bridge, the HTTP-client layer factory (base URL, auth, timeout), the retry-schedule builder from options, and the test helpers (a scripted `HttpClient` layer) | Copy the runner or the error bridge into each provider kit (DRY; one place to change it) |
| Inside a kit: `Effect.gen` programs, `Data.TaggedError` errors, `Schedule` retries, `Effect.timeout`; services as `Context` tags with `Layer`s | Effect types in a façade's public signature |
| Façade: a class per provider whose methods return `Promise<T>` and reject only with `DomainError` subclasses (the app's `mapCaughtError` already handles them) | Throw a raw tagged error, or `Error` with a string, out of a façade |
| Wire payloads in and out validated with **Zod** schemas (`zod` peer) | Effect Schema |
| `never` only where Effect's own types put it (`Effect<A, never, R>`, `Layer<…, never, …>`), and only in packages that list `effect` as a dependency — allowed by a new option on the workspace `restricted-syntax` rule, with a rule test | A lint suppression, or `never` anywhere else |
| Retry and timeout defaults in each kit's options schema, overridable per call site | Hard-coded attempts or durations without a named constant and a reason |
| No `as const`: literal unions through explicit type annotations or `z.enum` | `as const`, even in tests |

#### 8.B The OOP/SOLID documentation standard (decision E7)

Every class, method, function and module-level arrow function in a kit gets this block. Private helpers too; inline callbacks passed to `map`/`filter` do not.

```ts
/**
 * <One sentence: what it does.>
 *
 * <What it guarantees, what it refuses, how it fails.>
 *
 * **How to use:** <the call, its inputs and its result>; see the example.
 * **Where to use:** <which layer calls it (a Nest provider, a handler, a test), and where not to>.
 * **Design:** <the principle(s) it follows and how>, e.g. "SRP: only maps HitPay statuses;
 * DIP: depends on the `PaymentGateway` port, not on a provider; OCP: a new status is a new table row".
 *
 * @example
 * const session = await hitpay.createCheckout(request);
 */
```

Classes also say which **OOP** pillar they rely on (encapsulation, abstraction, inheritance or polymorphism) under **Design:**. Enforced by the lint rule **`workspace/require-design-doc`** (8-0c; it replaced the planned `docs:check` tool because a lint rule runs on the real AST inside `lint` with no second parser): every declaration's block needs **Design:**, exported ones also **How to use:** and **Where to use:**. Packages opt in with `requireDesignDocConfig`; new kits from the start, the earlier kits as the retroactive sweep (8-11) documents them, after which it moves into the presets. The sweep covers the 19 kits built before this phase and the app files the programme touched (found with `git diff --name-only` against the programme's base commit). Tests are exempt (their names document them).

#### 8.C The extraction recipe (every package follows it)

1. **Read.** The rules the routing table names, the current code, its tests, its callers (`rg` the imports), the installed library versions and docs.
2. **Write the package's capability table** (8.D) before code: what moves, what is new, what stays in the app and why.
3. **Scaffold** with `pnpm tools scaffold-package <name> [--contracts]` (refuses if the folder exists; move a fragment aside first).
4. **Move** existing code with `git mv` (history kept); rewrite imports with `pnpm tools rewrite-imports --move <path>=<pkg> <dir>`.
5. **Generalise** product nouns out behind ports or type parameters (the authorization noun-grep test applies to auth kits).
6. **Build new capabilities** test-first (one scripted-HTTP test per provider operation; one test per branch).
7. **Façade + options**: a Zod options schema; `forRoot`/`forRootAsync` when the kit has a Nest module (R7); no `process.env`.
8. **Database** (when the kit owns tables): a fragment in `prisma/<name>.prisma`, `// @fragment @kit/<name>` in `schema.prisma`, `db:schema`, then `prisma migrate diff` proves the intended SQL (zero for moves; a generated migration with `db:migrate:create` for new tables); security constants (R5) wired into `table-policies.ts`; seed builders (R10) used by the seeds, every new column seeded.
9. **Bind the app**: thin subclasses or aliases at the old paths only where Nest DI needs a class; otherwise import the kit directly. No re-export shims (§4.5).
10. **Document** every declaration per 8.B; write the README (what, install, options, examples, what stays in the product) and a changeset.
11. **Test** to 100% in the package's `__tests__/`; run the app's affected unit tests and `db:check-security`.
12. **Register**: `SERVER_ONLY_KIT_PACKAGES` (or the client list) in `packages/oxlint-config/import-boundaries.js`, the `ci.yml` filter, `apps/api` / `packages/shared` dependencies, Next `transpilePackages` when a web app imports it, `tooling.config.ts` inputs for security-SQL sources.
13. **Scoped checks**: package lint, typecheck, tests; the app's affected tests.
14. **Log**: the task's status here, `PROGRESS-<date>.md`, `enhancements.md` row.

#### 8.D Tasks, in order

| ID | Task | Packages | Effect | Done when | Status |
|---|---|---|---|---|---|
| 8-0a | `pnpm dev` stops waiting for every kit build: measure; let `dev` resolve kits through the `development` condition (or their watch builds) instead of `^build`; `build` and CI unchanged | — (turbo, workspace config) | — | Start-up measured before/after; every app still starts and hot-reloads a kit change | ✅ (2026-12-04: `turbo run dev --dry` build prerequisites **25 → 0**. Root cause: the API's rspack dev bundle took only `@workspace/*` from source (`/^@workspace\//`), so every `@kit/*` was an external loaded from `dist/`, and the root `dev` kept `^build` for it; the two `tsx watch` workers read `dist/` too. Fix: rspack bundles `/^@(?:workspace|kit)\//` from source in dev; the workers run `tsx watch --conditions=development`; root `dev` `dependsOn: []`. A dev bundle compiled with 52 kit/shared source modules inside and all 56 externals resolve from `apps/api`. Pinned by `dev-script-runtime.spec.ts` (+ root turbo check) and two new `dev-script.spec.ts`. Follow-up: the three `dist/` watchers (shared, messaging, api-client) are now redundant in dev) |
| 8-0b | Effect foundation: add `effect`, `@effect/platform-node`, `@effect/vitest`; the scoped `never` option on `restricted-syntax` (with tests); `@kit/effect` (runner, error bridge, HTTP layer factory, schedules, scripted HTTP test layer); ADR "Effect at the vendor edge" | `@kit/effect` | ✅ | 100%; ADR written; lint rule tests green | ✅ (2026-12-04: effect / @effect/platform-node / @effect/vitest **4.2.0** (peers of the kit). `@kit/effect` 100% (107 / 38 / 32 / 104, 60 tests): six tagged vendor errors, `VendorCallFailure` (`VENDOR_*` codes) via `toVendorCallFailure`, `withVendorPolicy` (time limit + jittered exponential retries for retryable kinds only), `sendJson`/`sendWithoutBody`/`withJsonBody` (Zod-validated answers), `forVendor`/`vendorHttpClientLayer` (base URL, fixed headers, **trace propagation off**: found that Effect's client sends `traceparent`/`b3` by default), `FacadeRuntime` (layer built once, typed failure → kit's `DomainError`, defect → `FacadeDefect`), `./testing` scripted `HttpClient`. `@kit/config`: `effectRestrictedSyntaxRules` + `publicEffectPackageConfig` (never only as a type argument of a qualified Effect type), 285 tests 100%. ADR 100 + cover; registered (boundaries, ci.yml); changeset) |
| 8-0c | `docs:check` tool (8.B) in `packages/tooling`, wired into `lint` for kits; the rule written into `rules/21-oop-and-solid-principles.md` | — | — | Tool 100%; fails on a missing block in a fixture | ✅ (2026-12-04: built as the lint rule `workspace/require-design-doc` in `@kit/config` (34 RuleTester cases) + the opt-in `requireDesignDocConfig` (3 preset tests); `@kit/config` 321 tests 100%; standard written into rules/21; `@kit/effect` opted in and documented to it) |
| 8-1 | Finish 3-1: the exception filter and domain-error table mechanism, API versioning mechanism into `@kit/http`; the RLS interceptor into `@kit/database`; cookies, throttling and client info | `@kit/http`, `@kit/database`, `@kit/rate-limit` | — | OpenAPI artifact unchanged; 100% | ✅ (2026-12-04: errors (`ExceptionMapper` + classifiers, `DomainErrorClassifier`, `ApiExceptionFilter` with ports) and `ApiVersioning` → `@kit/http`; `RlsScopeInterceptor` → `@kit/database/nest`; `PolicyThrottlerGuard` → `@kit/rate-limit/nest`; the app keeps thin subclasses, its tables and its Prisma classifier. All three kits 100%; 542 + 21 + 53 affected API tests unchanged and green. Cookies moved to 8-8, client info to 8-3) |
| 8-2 | Finish 5-2: the generic rule engine (kill switch → overrides → rules and share → default, experiments), rollout, contracts, security declarations, seed builders; the app's evaluator becomes a binding | `@kit/feature-flag` | — | Evaluation results identical (existing tests unchanged); 100% | ✅ (2026-12-04: `RuleEngine` (generic over subject, conditions, units, override levels) + `attributesRead`; `./contracts` (rollouts, decision vocabulary; `@workspace/shared` re-exports them); `featureFlagTablePolicies`; seed builders. Kit 100% (159 / 106 / 36 / 153, 33 tests). App evaluator is a binding; 188 feature-flag specs unchanged and green; security SQL byte-identical; shared 100%) |
| 8-3 | `@kit/identity`: request principal, actor context, auth / refresh / restricted-session / email-verified / mutation-intent guards, `track-auth-flow`, generic over the product's principal through ports | `@kit/identity` | — | Guard order unchanged; OpenAPI unchanged; 100% | ✅ (2026-12-04: credential readers, `ClientTypeResolver`, principal precedence, `FlowTracking`, `RouteAllowlist`, client info; `./nest` abstract access-token / refresh / optional-refresh / restricted-session / verified-email / mutation-intent guards. Kit 100% (166 / 94 / 47 / 164, 29 tests). The API's guards are thin subclasses with the same constructors; guard order untouched; all 8068 API unit tests green and unchanged. Session-device parsing stays in the app (display-only, product schemas); OpenAPI checked in the final e2e gate) |
| 8-4 | Phase 6 `@kit/authorization` (6-1 … 6-4) on top of `@kit/identity`: generic scope port for stores, super admin kept, repositories stay app-side, record ownership and tenant membership behind ports, the noun-grep test, CASL `./ability`, RLS blocks into `@kit/rls` | `@kit/authorization`, `@kit/rls` | — | Deny-by-default and the four allow paths unchanged; 100% | ✅ except the cache slice, moved into 8-9 (decisions 2026-12-04: the RBAC Prisma models stay in the product — `Role` carries `kind RoleKind`, `templateKey MembershipRole?` and relations to `Membership` / `MembershipLocationScope` / `Tenant`, i.e. tenant-role templates the 6-1 rule keeps out of the kit; the commands stay as orchestration over the product's repositories, audit and outbox (repositories stay app-side, decision of 2026-12-04), their rules now in the kit's aggregates and policies; the RLS building blocks were already in `@kit/rls` since phases 3–4 — the app's generator files left are its own rule vocabulary). History: (2026-12-04 slice A ✅: `@kit/authorization` with `AccessDecider` + the four allow paths, `StoreScope`, the request/facts model, and the administration policies (escalation, separation of duties, protected holders, permission holders) refusing with the product's errors; the noun-grep test (6-1). Kit 100% (78 / 61 / 38 / 70, 18 tests); the API's domain files are bindings; 428 authorization specs unchanged and green. Slice B ✅ `./ability` (projection without CASL types). Slice D ✅ the four aggregates (Role, Permission, UserAuthorization, SupportAccessGrant) with injected refusals; kit 100% (243 / 132 / 106 / 232, 39 tests); 1054 API specs unchanged. Next: the models as a Prisma fragment, generic commands, RLS blocks into `@kit/rls`; the kernel cache + cross-instance invalidation after `@kit/cache` (8-9)) |
| 8-5 | Payments: `@kit/payment-gateway` keeps the port (split by capability, ISP), money, errors and `./testing` (fake + contract suite); each provider becomes its own package with its full API | `@kit/payment-gateway`, `@kit/billplz`, `@kit/chip`, `@kit/hitpay` | ✅ | Every capability row ✅ with a test; existing payment flows unchanged; 100% | ✅ (2026-12-04: port split into `CheckoutPort` / `PaymentStatusPort` / `RefundPort` / `PaymentCallbackPort`; `SignedCallbackGateway` base, `paymentGatewayErrorOf`, framework-free `verifyGatewayContract`; Billplz 35 operations (v3/v4, payouts, Senangpay + OCBC cards, X Signature for callbacks/redirects/cards, moved out of `@kit/signature`), CHIP 32 Collect + 25 Send operations (Send's per-request epoch/checksum, RSA-SHA512 webhooks), HitPay 31 operations (payment requests, charges, refunds, balances, payouts, recurring billing, webhook endpoints; its shop/POS APIs out of scope, documented). `@kit/effect` gained `VendorApi`, `VendorFacade`, `withQuery`, `JsonBody`, `fetchLikeHttpClient`. Every kit 100%; 180 payments + webhooks specs green, import paths changed and one assertion updated for the retried-transport behaviour) |
| 8-6 | Email: `@kit/email` (message model, transport port, failure kinds, retry schedule, Mailpit and disabled transports, base layout renderer, the template-definition API and a starter "design your own" template + guide) and `@kit/resend` (the full Resend API over the Effect HTTP client, webhook signature verify and event mapping) | `@kit/email`, `@kit/resend` | ✅ | Email logs, previews and broadcasts unchanged; 100% | ✅ (2026-12-04: `@kit/email` holds the port, failure kinds, the themed base template (the app's is a subclass), the starter template, RFC 8058 headers, the Mailpit transport and contracts; `@kit/resend` holds 74 operations, the transport, the Standard Webhooks verifier and the event mapping; the `resend` SDK is removed. Retries are the kit's call policy (the app turns them off: BullMQ owns them). No "disabled" transport: it would have no consumer. Both kits 100%; 712 notifications specs green) |
| 8-7 | SMS and push: `@kit/sms` (port, Mailpit and disabled senders) + `@kit/twilio`; `@kit/push` (port, Mailpit and disabled senders, token cipher port) + `@kit/fcm` (HTTP v1 over Effect, service-account JWT) + `@kit/apns` (HTTP/2 token auth) | 5 packages | ✅ | Existing channel behaviour unchanged; 100% | ✅ (2026-12-04: `@kit/sms` (port, disabled, Mailpit preview), `@kit/push` (port, native routing, disabled, Mailpit preview, `PushTokenCipher` port), `@kit/twilio` (18 operations: messages, media, Messaging Services, sender pools, Lookup; `TwilioSmsSender`; callback verifier/schemas/opt-out), `@kit/fcm` (HTTP v1, service-account JWT tokens cached, FID-first with token fallback on 404; no Firebase Admin SDK), `@kit/apns` (HTTP/2 token auth, every push type; `node:http2`, not Effect — APNs is HTTP/2-only); `ChannelSendResult` in `@kit/core`, `escapeHtml` in `@kit/email`. All 100%; 687 notifications specs green. Fixed: unescaped text in the Mailpit SMS/push previews, and an APNs refusal with a non-JSON body that crashed the stream handler) |
| 8-8 | Authentication: `@kit/auth-session`, `@kit/password`, `@kit/mfa`, `@kit/passkeys`, **magic link** (`@kit/magic-link`) and **social sign-in** (`@kit/social-sign-in`, generic OAuth 2.0 / OIDC + providers), the app endpoints and tables, and the **client side** (`@kit/api-client` with an auth client; sign-in pages on web, admin, merchant and mobile) | 7 packages + app + UI | breached-password and social HTTP only | Browser e2e for each sign-in path; mobile unit tests; 100% | 🟡 (2026-12-04 part 1 ✅: `@kit/password`, `@kit/mfa`, `@kit/passkeys` (+ `/contracts`), `@kit/auth-session` built at 100% and bound in the app (`@nestjs/jwt` removed; 401 bodies unchanged; 2,125 identity/files/platform specs green); one-time secrets into `@kit/encryption`, `VendorApi.text` into `@kit/effect`. Part 2 ✅ magic link: `@kit/magic-link` 100%, table + migration (generated) + seeds + RLS, request/redeem (link or code) commands with the second factor shared with the password through `SecondFactorChallenge`, email template, pages on web/admin/merchant, the mobile code screen, unit + e2e specs. Part 3 ✅ social sign-in: `@kit/social-sign-in` 100% (generic OAuth 2.0 / OIDC engine with PKCE, state, a browser binding and nonce; JWKS-verified ID tokens; Google, Apple, Microsoft, GitHub, Facebook), two tables + migration (generated) + seeds + RLS, start / return / complete / link / unlink with the shared second-factor step (first factor `SOCIAL`), "Continue with …" on the shared sign-in form, `/auth/social/callback` on web/admin/merchant, Linked accounts in the security settings, the mobile buttons and deep-link callback screen, unit + e2e specs. Part 4 ✅ 2026-12-06 client side: `@kit/api-client` (engine + `./auth` redirect helpers + `./passkeys` browser ceremony), bound in client, web, admin, merchant and mobile — see plan 5.1) |
| 8-9 | Infrastructure kits: `@kit/outbox` (out of `@kit/messaging` + the app's retention and processors), `@kit/cache`, `@kit/jobs` (out of `@kit/messaging` + the app's registry), `@kit/transaction-log`, `@kit/health`, `@kit/logging`, `@kit/reports` (CSV / PDF / XLSX engine, fonts), `@kit/pg-backup` | 8 packages | — | Behaviour unchanged; 100% | ⬜ |
| 8-10 | `@kit/github` (the REST client, wire schemas, caches, webhooks client) | `@kit/github` | ✅ | GitHub integration unchanged; 100% | ✅ constants, wire schemas, GraphQL documents (`createPullRequestQueries(limits)`), `GithubResponseCache` over clock/log/transient ports; transport, clients, mappers, webhooks client stay in the app (they emit `@workspace/shared` types and app errors — R1) |
| 8-11 | Retroactive OOP/SOLID documentation sweep (8.B) over the earlier 19 kits and the programme's app files; `docs:check` covers them | all kits | — | `docs:check` green repo-wide for its scope | ⬜ |
| 8-12 | Final gate, coverage tables, the 9-phase table, the progress log, the end-of-round report | — | — | G1–G8 all true | ⬜ |

#### 8.E What each new package covers (capability tables, verified against the provider's published API reference before coding)

Rows marked **move** exist today; **new** are built this phase. Every provider operation gets a typed request, a Zod-validated response, a tagged error per failure kind and a scripted-HTTP test (E8: no live calls).

| Package | Capabilities |
|---|---|
| `@kit/payment-gateway` | **move**: checkout, status, refund, callback verification port, money (integer minor units), errors, callback envelope, provider HTTP helper (rewritten over `@kit/effect`). **new**: the port split by capability (ISP): `CheckoutCapable`, `RefundCapable`, `BankListCapable`, `RecurringCapable`, `PayoutCapable`, `TokenisedChargeCapable`; `./testing` exports the fake gateway and the shared contract suite every provider runs |
| `@kit/billplz` | **move**: bills (create, get), callback + redirect `x_signature` verification (from `@kit/signature`). **new**: collections and open collections (create, get, list, activate, deactivate), bills (delete, transactions), FPX bank list and payment gateways, bank-account verification, payment-order collections and payment orders (payouts) with limits, webhook rank, card tokenisation and tokenised charges (recurring), customer receipt delivery settings |
| `@kit/chip` | **move**: purchase create and status, RSA-signed callback check. **new**: purchases (cancel, capture, release, refund, charge with a recurring token, delete a recurring token), payment methods (incl. FPX banks), clients (CRUD, recurring tokens), webhooks (CRUD), public key, account balance and turnover, company statements, billing templates and subscribers (recurring billing), CHIP Send (payouts) as `./send` |
| `@kit/hitpay` | **move**: payment requests (create, get), refunds, HMAC webhook check. **new**: payment requests (delete, list), charges (list, get), recurring billing (subscription plans CRUD, subscriptions create/get/update/cancel, charge a saved card), webhook events registration, invoices, payment links, payouts/transfers where the API offers them |
| `@kit/email` | **move**: outbound email model, transport port, failure kinds, Mailpit transport, the base layout renderer. **new**: disabled transport, retry schedule, the template-definition API (typed props, subject, preheader, blocks), a starter template and `docs/` guide for designing one's own |
| `@kit/resend` | **move**: send. **new**: batch send, get, update and cancel scheduled emails, domains (CRUD, verify), API keys, contacts and audiences/segments, broadcasts (CRUD, send), webhook signature verification (Svix scheme) and event → delivery-status mapping. The `resend` SDK dependency is replaced by the Effect HTTP client |
| `@kit/sms` / `@kit/twilio` | **move**: SMS port, Mailpit and disabled senders, Twilio send. **new**: Twilio messages (fetch, list, redact, delete), status-callback signature check, Verify (start, check) |
| `@kit/push` / `@kit/fcm` / `@kit/apns` | **move**: push port, native/Mailpit/disabled senders, token cipher. **new**: FCM HTTP v1 over Effect (token, topic, condition targets; topic subscribe/unsubscribe; service-account JWT with `effect/jose`; `UNREGISTERED` → token cleanup), APNs (alert, background, voip types; priority, collapse id, expiration; ES256 provider token; error reasons) |
| `@kit/identity` | **move**: guards, request principal, actor context, `track-auth-flow` |
| `@kit/auth-session` | **move**: token service, session issuer, access-token state, device sessions, refresh rotation, new-device verification (sends through `@kit/email`) |
| `@kit/password` | **move**: hashing, breach policy (HIBP range API over Effect), reuse checker, reset tokens |
| `@kit/mfa` | **move**: TOTP, backup codes, enrolment and login-challenge aggregates, MFA recovery |
| `@kit/passkeys` | **move**: WebAuthn ceremonies, passkey and challenge aggregates, app associations |
| `@kit/magic-link` | **new**: single-use sign-in links (hashed token at rest, expiry, one use, rate-limited request, same-browser check option), delivered through `@kit/email`; MFA still applies after the link |
| `@kit/social-sign-in` | **new**: generic OAuth 2.0 / OIDC (authorization URL with PKCE, state and nonce; code exchange; ID-token verification against JWKS with `effect/jose`); providers Google, Apple, Microsoft, GitHub, Facebook; account-linking rules (8.F) |
| `@kit/api-client` | **move**: `packages/api-client` (transport, refresh, breaker, rate-limit handling). **new**: the auth client (password, magic link request/consume, social redirect/callback, passkey ceremony, MFA challenge) used by web, admin, merchant and mobile |
| `@kit/outbox`, `@kit/jobs` | **move**: the dispatcher, scheduler and signed tenant job context out of `@kit/messaging`; the app's generic retention and processors |
| `@kit/cache` | **move**: the two-tier cache, cipher, invalidation bus, health indicator |
| `@kit/transaction-log`, `@kit/health`, `@kit/logging` | **move**: as named in the round-2 proposal (generic parts only) |
| `@kit/reports` | **move**: the CSV/PDF/XLSX streaming renderers and the font registry; the analytics report stays in the app |
| `@kit/pg-backup` | **move**: `pg_dump` to object storage, the restore drill, the backup queue |
| `@kit/github` | **move**: the REST client, wire schemas, response and pull-request caches, webhooks client (over Effect) |

#### 8.F Assumptions taken (the owner can change any of them; recorded so nothing is silent)

| # | Assumption | Why |
|---|---|---|
| A1 | Social providers: Google, Apple, Microsoft, GitHub, Facebook | The common five; the engine is generic so more are config |
| A2 | Account linking: a social identity links to an existing account automatically only when **both** emails are verified; otherwise the person signs in first and links from their account page | Prevents account takeover through an unverified provider email |
| A3 | Magic link on web, merchant and mobile sign-in; admin sign-in offers it too but MFA still follows | Staff accounts keep their second factor |
| A4 | Magic link lifetime 15 minutes, single use, hashed at rest | Industry norm; named constants in options |
| A5 | New tables (social identities, magic-link tokens) are generated migrations; the owner runs migrate and seed on the dev database | Rules 08 and the owner's standing rule |
| A6 | "Everything the provider offers" is taken from each provider's published API reference on the day the package is built; anything the reference marks deprecated is left out and listed in the README | Deprecated endpoints would become dead code |
| A7 | `@kit/effect` is added as the shared Effect kit | One runner and error bridge (DRY), not one per provider |

#### 8.G What could stretch it

| Risk | Response |
|---|---|
| APNs needs HTTP/2; Effect's Node HTTP client may not speak it | Verify in 8-7 first; if it doesn't, the APNs sender uses Node's `http2` behind the same Effect service interface and the README says why |
| A provider's reference is unclear on a payload | Model it from the reference, mark the field optional only when the reference says so, and list the doubt in the README; no live call to settle it (E8) |
| The documentation sweep (8-11) is large (19 kits) | Done kit by kit, each with `docs:check` green before the next |
| Sign-in UI work spans four apps | One shared auth client; each app's page changes are small and covered by its browser suite |

| ✅ Do (8) | ❌ Don't (8) |
|---|---|
| Keep existing behaviour identical while adding capabilities (existing tests stay unchanged) | Change an existing flow's behaviour silently while adding a new capability |
| Log every finished task here and in `PROGRESS-<date>.md` right away | Batch the logging to the end |
| Call a provider only through scripted HTTP in tests | Any live provider call this round |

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

### Phase R3 — round 3: the notes plan, all 56 items (started 2026-12-05)

Source of truth for *what*: `PLAN-2026-12-04-pending-extractions-simplifications.md` (index of every id, §1–§4 details,
§5 owner decisions Q-1 … Q-7, §6 order). This section says **what "done" means, how I will work, and the step-by-step
guide**. Owner's order (2026-12-05): implement everything in one sitting; log after every small phase/module; strict
OOP/SOLID with documentation on every function — including the code written in earlier rounds; do not stop until 100% and
the full gate is green.

#### R3.0 End goals

| # | Goal | Measured by |
|---|---|---|
| R3-G1 | Every one of the 56 items in the plan index is ✅ (or, for an item that genuinely needs the owner — running a migration, a live call — 🟡 with the reason and everything else done) | The plan index status column |
| R3-G2 | Seeds: one constants module for every fixed value; every seed module generates through `@kit/faker` factories; 10× volume within ≤ 3× time; a quality check in CI; random seed by default (printed, replayable), CI too | P-04 … P-11 "Done when" cells |
| R3-G3 | API and browser e2e create their own data (API first, factories as fallback) and pass on two different seeds | Two `ci:local --e2e-only` runs with different `FAKER_SEED` |
| R3-G4 | The simplifications land with no behaviour change: generated security SQL byte-identical (A-11), OpenAPI unchanged, query keys unchanged (F-01), every existing test unchanged unless the item removes the thing it tests | `db:check-security`, OpenAPI diff, query-key snapshot |
| R3-G5 | Every extraction is a registered `@kit/*` package following the 8.C recipe | Registration checklist (8.C step 12) per kit |
| R3-G6 | **OOP/SOLID documentation (8.B) on every class, method and function** in every kit (the 19 older ones included) and in every app file touched by the programme, earlier rounds included; enforced by `workspace/require-design-doc` | `pnpm run lint` with the rule on for those scopes |
| R3-G7 | 100% statements, branches, functions and lines in **every** workspace (apps, packages, new kits); thresholds at 100 | Final coverage tables |
| R3-G8 | The full gate passes once at the end: `format → showcase:generate → lint → typecheck → test → test:e2e → ci:local` | Commands and results in `PROGRESS-2026-12-03.md` |

#### R3.1 How I will work

| Rule | Why |
|---|---|
| One item at a time in the §6 order; each item: read (P-01 audit of the area first) → write tests → change code → scoped checks (package lint, typecheck, tests with coverage; affected API specs) → log | Small, verifiable steps; the audit happens where the code is changed |
| Log after every item: its row here (R3.3), a row in `PROGRESS-2026-12-03.md`, its status in the plan index | Owner sees progress without waiting for the end (I-7) |
| Every new or touched declaration gets the 8.B block: what it does, guarantees and failures, **How to use**, **Where to use**, **Design** (SOLID principle(s) and OOP pillar) | Owner's rule (R3-G6) |
| Edits only with Edit/Write; moves with `git mv` or `mv` (never `rm -rf`); no commits; no lint suppressions; no new lint exception without asking | Standing rules |
| Never run migrate/seed/reset on the dev DB; migrations are generated (`prisma migrate diff` from schema to schema when the dev DB has pending migrations) | Standing rules; the owner runs them |
| Coverage after each module, not at the end; branch-free code where a value is guaranteed | Lessons I-3, I-4 |
| A smoke sample before asserting on generated data | Lesson I-5 |
| Full gate once at the end; if it fails, fix the root cause and rerun the whole gate | Standing rule |

#### R3.2 Step-by-step guide

| Step | Items | How, in order |
|---|---|---|
| 1 | **P-04** seed constants | 1. `grep` every fixed email, password, slug, tenant/branch name in `prisma/seed/**`, `apps/*/e2e/**`, `apps/api/test/**`. 2. Write `prisma/seed/constants.ts` (typed records: `DEMO_ACCOUNTS`, `PLATFORM_ADMINS`, `SEED_MERCHANT` with its two branches and users, `DEMO_PASSWORD`). 3. Replace literals in seed modules and API e2e helpers with imports. 4. Spec: every account in `docs/technical/*` login tables exists in the module; the superadmin row never carries a GitHub link. |
| 1 | **N-06** `uuidFor` | 1. Read `deterministic-uuid.ts` and its callers. 2. Add `uuidFor(namespace, key)` to the faker uuid provider (same RFC 4122 v5-style algorithm, byte-identical output) + façade method + tests against the current ids. 3. Seeds import it; move the old file to the scratchpad. |
| 2 | **P-05 / A-19** factories, **S-01** | 1. One pure factory per aggregate in `prisma/seed/factories/` taking a `SyncFaker` and returning a fully populated `Prisma.<Model>CreateManyInput` (every column; ids from `uuidFor`). 2. Convert the remaining seed modules in inventory order (plan §3.1 of the faker plan), keeping fixed rows from P-04. 3. Remove the duplicate `cycle`. 4. Seed specs per module (shape, valid states, every column filled). |
| 2 | **P-06** volume, **P-07** quality check, **S-02** | 1. `seed/volume.ts`: today's counts × 10 per generated table. 2. `createMany` in chunks of 1,000. 3. Timer around the seed; fail when > 3× the recorded baseline. 4. Extend the seed-coverage check: enum values per column, lifecycle states, minimum counts from `volume.ts`; a test that removes a state and expects failure. 5. Delete `rand`/`randInt`. |
| 3 | **P-08**, **P-09**, **P-10**, **P-11** | 1. Inventory specs that read seeded non-fixed values (`grep` for seeded names/ids). 2. Per spec: create data through the API (or factories on the test DB where no endpoint exists) in `beforeAll`. 3. Same for Playwright via fixtures. 4. Seed CLI: random seed by default, printed; `FAKER_SEED`/`--seed` replay; CI prints its seed. 5. Run e2e with two seeds. 6. `database.md` seed section. |
| 4 | **A-10** | `platform/domain/errors/domain-error.ts` `domainError(code, message)` class factory (Factory Method + inheritance; OCP), tests; convert fixed-message errors catalogue by catalogue; dispatch specs unchanged. |
| 4 | **A-11** | Each context exports `<context>.system-operations.ts`; the registry composes them; `db:check-security` byte-identical. |
| 4 | **A-12**, **A-13**, **A-21** | Split the operations repositories file per aggregate; extract mapper/write helpers from the 92-line method; re-export `@kit/passkeys` types. |
| 4 | **A-20** | `prisma migrate status` (read-only); remove retired kanban models/column/command/code/tests/docs/exemptions; migration generated with `prisma migrate diff`; security SQL regenerated; the owner runs migrate. |
| 4 | **F-08**, **F-03**, **A-01**, **A-02** | Root-cause the showcase temp folder (write to `os.tmpdir()`), move the folder to the scratchpad, `.gitignore` guard; shared auth-route classifier + strict redirect in `@workspace/client`; typed TanStack route tree (read installed generator options); zod bundled into the k6 script. |
| 5 | **F-01** → **F-02** → **5.1** | Router generated from the contract with overrides, query-key snapshot first; remove `admin*`/`merchant*` variants after proving every caller sends `X-Client-Type`; move the client engine into `@kit/api-client` (8.C recipe), product router stays. |
| 6 | **F-04 … F-07**, then **F-09**, **F-10** | Shared label table, emoji search, showcase scripts, one guide component; then split the big web and native files (state hook / view / keyboard), public props unchanged. |
| 7 | **A-14 … A-18**, **8-9a … h**, **8-10**, **N-01 … N-05** | Each through the 8.C recipe; N-04 with A-14 (`@kit/http`), N-03 with A-16 (`@kit/core`). |
| 8 | **D-01**, **D-02**, then **P-02**, **P-03** | Turn `requireDesignDocConfig` on kit by kit and write the blocks, then move it into the presets; extend the rule's scope to the app files the programme touched; remove redundant `dist/` watchers in `dev`; then the remaining locales and national ids from open data. |
| 9 | **P-01** final sweep, **C-01**, **G-01** | Read every file no step touched; coverage to 100% everywhere, thresholds at 100; the full gate; the final report (coverage per workspace, gate per workspace, the 9 phases, real problems + roll-ups, what was added, own-ups, what's left, ELI5, how to test on the front end). |

#### R3.3 Progress

| Step | Items | Status |
|---|---|---|
| 1 | P-04, N-06 | ✅ P-04 (`@workspace/demo-accounts`; seed, 81 API e2e files, web browser suites and the 4 quick-login lists read it; docs drift spec) · N-06 (`uuid.uuidFor` with a pure SHA-256, byte-identical ids; 45 files switched, old module retired). Also fixed: 4 repo-guard failures found by the baseline (R3-1 … R3-4) |
| 2 | P-05 / A-19, S-01, P-06, P-07, S-02 | 🟡 P-06 ✅ (e2e 802 / 802, seed 210 s ≤ 348 s); S-01 ✅; S-02 ✅; P-05 🟡 (factories for volume tables; scenario text stays curated); P-07 ✅ (enum-value + volume-minimum rules; 149 gaps → 0: ~105 seeded as real states, ~44 exempted with structural reasons) |
| 3 | P-08, P-09, P-10, P-11 | ✅ P-08 (802 / 802 on seeds 1 and 2) · P-09 (all 23 database + browser steps green on random seeds 3101093401 / 1782914711 / 981986288) · P-10 (CSPRNG default, printed; CI unpinned) · P-11 (`database.md`) |
| 4 | A-10, A-11, A-12, A-13, A-20, A-21, F-08, F-03, A-01, A-02 | 🟡 ✅ A-01 (fallback), A-02, F-08, F-03, A-21, A-13, A-12, A-10 (162 errors), A-11 (SQL byte-identical) · ⛔ A-20 (blocked: the owner runs `db:kanban-convert -- --verify` on the dev DB first — kanban.md's manual gate) |
| 5 | F-01, F-02, 5.1 | ✅ F-02 (15 copies removed), F-01 (router built from the contract; keys pinned), 5.1 (`@kit/api-client`: engine + `./auth` + `./passkeys`, 100 % ×4) |
| 6 | F-04, F-05, F-06, F-07, F-09, F-10 | ✅ F-04, F-05, F-06, F-07, F-09, F-10 (2026-12-06) |
| 7 | A-14 … A-18, 8-9a … h, 8-10, N-01 … N-05 | ✅ N-03 (utilities → `@kit/core`), A-16 (shutdown + correlation → `@kit/core/node`), 8-9d (`@kit/logging`; fixed the doubled log lines), N-02 (throttler storage + one `ThrottlerPolicies` table → `@kit/rate-limit/nest`), 8-9e (`@kit/health` + `/contracts`), A-14 (`@kit/http/request-info` + `/contracts`; fixed 2 guard slips of mine and the stale-`dist/` script runs), A-15 (`@kit/outbound-guard`), 8-9c (`@kit/transaction-log`), 8-9h (`@kit/pg-backup`), 8-9g (`@kit/jobs`), N-05 (`@kit/idempotency/nest` interceptor over an HTTP-ports adapter; fixed my replay-500 slip), N-01 (`@kit/storage/local` — the local-disk driver over a routes port), 8-9b (`@kit/cache` + `/redis` `/contracts` `/testing`), 8-9a (`@kit/outbox` — dispatcher, hand-off relay, shared settler, retention), A-17 (`@kit/seed-coverage` + `/pg`; fixed my vacuous package-script guard), 8-9f (`@kit/reports` + `/xlsx` `/pdf` `/testing`; wall-clock helpers → `@kit/core/contracts`), N-04 (`RequestStartMiddleware` + `serializeOpenApiArtifact` → `@kit/http`), 8-10 (`@kit/github` — wire schemas, GraphQL documents, response cache), A-18 (`@kit/notifications` — channel preferences, quiet hours / digest timing, SMS segments + country allow-list + daily caps, destination keys, delivery outcome). **Step 7 complete.** |
| 8 | D-01, D-02, P-02, P-03 | 🟡 D-02 ✅ · D-01 ✅ (2026-12-06: every `@kit/*` documented, the rule moved into the three public presets, 49 per-kit overrides removed) · P-03 ✅ (28 national-id schemes) · P-02 🟡 (53 of 71 locales; 18 wait on an owner decision — no open postal data) |
| 9 | P-01 sweep, C-01, G-01 | 🟡 P-01 stragglers ✅ (10 more `domainError` one-liners) · C-01 ✅ (every TS workspace 100 % ×4, every floor at 100; on the way: a stale ui-native Jest resolver, 240 lines of uncounted docs-sync CLIs, a stale API reference and 28 showcase defaults my splits had lost — PROGRESS R4-2 … R4-6) · R4-7 seed `tsconfig.tsx.json` fix · R4-8 six missing bundle budgets · FK-01 ✅ `@kit/faker` replaced by `@faker-js/faker` (seed-owned en_MY locale, places and byte-identical ids; `packages/faker` removed) · D-03 (app-wide design docs) 🔵 — 9 of 22 workspaces at 0 with the rule on (load-runner, server-agent, docs-content, analytics-consumer, tokens, api-client, docs-renderer, docs-sync, apps/docs; 1,787 of 39,028 findings) · P-01 full read 🔵 — same 8 read; 4 real bugs fixed in docs-sync (link injection, SSRF `::`, import duplicate-on-corrupt-state, + hygiene), 1 leak in load-runner (PROGRESS D-03) · G-01 ⬜ (runs once, last) |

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
| 0a | 17–23 | | | 2026-12-03 | ✅ (B5 🟡: the daily doctor's alert hook) |
| 0b | 5–7 | | 2026-12-03 | 2026-12-03 | ✅ (0b-6 🟡: wired with the first table-owning package) |
| 1 | 2–3 | | | | 🟡 (the `cache` pilot was overtaken by the later phases; the cache itself moves in 8-9) |
| 1b | 11–13 | | | | ✅ (`@kit/signature`, `@kit/payment-gateway` with Billplz, CHIP, HitPay) |
| 2 | 13–16 | | | | ✅ |
| 3 | 11–14 | | | | 🟡 (3-1 remainder is task 8-1) |
| 4 | 14–18 | | | 2026-12-03 | ✅ |
| 5 | 14–19 | | 2026-12-04 | | 🟡 (5-2 remainder is task 8-2) |
| 6 | 12–16 | | | | ⬜ (task 8-4) |
| 8 | (new, round 2) | | 2026-12-04 | | ⬜ planned |
| F (faker, seeds, audit; `PLAN-2026-12-04-faker-seeds-and-audit.md`) | — | | 2026-12-04 | | 🟡 Step 0 ✅ (OpenAPI regenerated; e2e 802 / 802 API, all browser suites green) · Step 1 🟡 (`AUDIT-2026-12-04.md`: every file scanned, flagged files read; line-by-line read pending as P-01) · Notes for later: `PLAN-2026-12-04-pending-extractions-simplifications.md` (2026-12-05: every open question answered, all rows approved, none built) · Step 2 ✅ except 2.11 (`@kit/faker`: 21 provider groups, modifiers, façade, `en_US` / `ms_MY` / `en_MY` from open data, 100% ×4; FakerPHP's other ~67 locales ⬜) · Step 3 🟡 (3.1 inventory ✅; 3.3 faker is the seed's only random source, `prng.ts` retired, 7 modules on faker, all e2e green; 3.2, 3.4–3.8 ⬜) · Steps 4–6 ⬜ |
| R3 (the notes plan, 56 items; §Phase R3) | — | | 2026-12-05 | | 🟡 started |
| 7 | 6–9 | | | | ⬜ (not this round) |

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
