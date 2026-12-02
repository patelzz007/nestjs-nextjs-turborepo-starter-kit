# Plan — tenant isolation hardening, borrowed from nestarc and CASL (written 2026-11-22)

Goal: take the five ideas worth borrowing from four outside sources and fit them into what we already built (ADRs 062, 067, 089, 090, 092, 093), without adopting any of the libraries. Nothing here replaces the generated security SQL: every change below is a change to the TypeScript in `apps/api/prisma/security/`, the tests, or the boot proof.

Status: **planning only, nothing built.** All four owner decisions (§2) were made on 2026-11-22. The plan is ready to start when the owner says go. Parts are marked ✅ when done, each with a note on what was done and how each problem was solved.

| Source | What we take from it |
|---|---|
| [nestarc/nestjs-tenancy](https://github.com/nestarc/nestjs-tenancy) and its [CLI page](https://nestarc.dev/packages/tenancy/cli) | The RESTRICTIVE tenant guard (part A), the `doctor` live-database audit (part B), "inconclusive is not a pass" (part E) |
| [nestarc multi-tenant SaaS guide](https://nestarc.dev/guide/multi-tenant-saas) | The production checklist and telemetry list (part D) |
| [NestJS authorization with CASL and Prisma](https://www.rakibulinux.com/blogs/nestjs-casl-prisma-authorization) | Field-level rules and `permittedFieldsOf` (part C) |
| [s1owjke/prisma-rls](https://github.com/s1owjke/prisma-rls) | Nothing to build. It filters in the app instead of the database, which ADR 067 rejects ("the database is the main enforcer"). Listed so nobody re-asks |

---

## 1. What we already have (do not rebuild)

Checked on 2026-11-22 against the code, so each part below starts from the real gap.

| Their feature | Ours |
|---|---|
| Fail closed without a tenant | `MissingTenantContextError`, ADR 010; `e2e/rls/runtime-role.e2e-spec.ts` DB-001 |
| Transaction-local `set_config`, PgBouncer transaction mode | `src/prisma/tenant-transaction.service.ts`; `docs/technical/operations/connection-pooling.md` |
| Settings cleared after commit and rollback | `e2e/tenant-transaction-session.e2e-spec.ts` DB-005 |
| FORCE RLS, non-superuser `NOBYPASSRLS` runtime role, checked at boot | `src/platform/infrastructure/database/runtime-role-proof.ts` |
| Policy drift check | `db:check-security`, `db:security-snapshot --compare` |
| Isolation sweep over every table | `e2e/rls/cross-tenant-isolation.e2e-spec.ts` reads the tables from the catalogue, not a list |
| Tenant on request logs | `src/platform/infrastructure/logging/logs.service.ts` adds `tenantId` from the request context |
| Tenant on queue jobs | HMAC-signed `TenantJobContext` (`src/platform/infrastructure/jobs/tenant-job-context.service.ts`) |
| Tenant-scoped cache keys | `tenantScope` / `userScope` cache keys |
| TRUNCATE not granted | `05-grants.sql` grants only SELECT, INSERT, UPDATE, DELETE |

## 2. Decisions the owner must make first

| # | Question | Status | Answer | Blocks |
|---|---|---|---|---|
| Q1 | When a session has **no** tenant bound (a customer on the web app, a refresh-token subject), should the tenant guard let the permissive policies decide, or refuse? | **Decided (owner, 2026-11-22): approved** | The generator works out each table's mode from the rules it already declares (§A.2): a table only members can reach requires a bound tenant; a table with a public, owner or customer path keeps `bound`. Overrides need a written reason | Part A |
| Q2 | Does any real product need "same record, different editable fields per role"? | **Decided (2026-11-22; the owner delegated it): write the rule down, build nothing** | No new mechanism. The repository already answers this by splitting a record's fields across routes, each with its own verb (ADR 092: reward audience and images need `reward.update`, publishing needs `reward.publish`). Write that down as the rule (§C) | Part C |
| Q3 | Should the security doctor (a Go binary, B.7a) run after every deploy? | **Decided (owner, 2026-11-22): yes** | In every release, after `migrate`, before the switch, plus CI and a daily drift check (§B.8) | Part B |
| Q4 | Should the tenant be a metrics dimension? | **Decided (owner, 2026-11-22): yes, keep it in** | `tenantId` is a first-class column on every metric point, trace, log line and job record, with the series limit counted per tenant (§D.3) | Part D |

---

## Part E (first) — make the isolation tests unable to pass by proving nothing

Done first so parts A and B change policies under tests that are known to bite.

**Why.** nestarc's `doctor --active` reports "inconclusive" when a tenant has no fixture row, instead of passing. Our read sweep compares tenant A's actors against tenant B's rows, but only six tables (`TABLES_TENANT_B_ALWAYS_HAS`) must hold B rows. For any other tenant table with no B rows, "no leak" is vacuously true. The insert test names 7 tables by hand. Updates, deletes and moves already loop over every table.

| Step | Change | Files |
|---|---|---|
| E.1 | The sweep records, per tenant table (`tablesWithColumn(client, "tenantId")`), how many tenant B rows existed as the table owner. A table with zero fails the test, naming it, unless it is in a declared `NO_TENANT_B_ROWS` map with a written reason | `e2e/rls/cross-tenant-isolation.e2e-spec.ts` |
| E.2 | Seed tenant B rows in every table E.1 names, every column filled | `e2e/support/two-tenant-fixture.ts` |
| E.3 | Insert sweep over every tenant table: as A's Owner, copy one of A's rows with a new id and `tenantId` = B (`INSERT … SELECT * FROM jsonb_populate_record(NULL::"T", to_jsonb(a) \|\| jsonb_build_object('id', …, 'tenantId', B))`). Expect SQLSTATE `42501` exactly. A foreign-key (`23503`) or unique (`23505`) error fails the test, because it means RLS never answered | same spec |
| E.4 | Replace the 7 hand-written inserts with E.3, keeping only the ones that check something E.3 cannot, such as a store-scoped row | same spec |

**Acceptance.** Every table with a `tenantId` column either has tenant B rows in the sweep or a listed reason. Every such table refuses a cross-tenant insert with `42501`. No assertion was weakened.

**Not built:** a reusable `expectTenantIsolation(table)` helper like nestarc's. Our sweep already covers every table the day it lands, so a per-table helper would only add a second place to forget.

---

## Part A — a RESTRICTIVE tenant boundary on every tenant table

**Why.** PostgreSQL ORs permissive policies together and ANDs restrictive ones. Today all 297 of our policies are permissive (`grep -c "AS RESTRICTIVE" 04-policies.sql` = 0). The tenant boundary lives inside each permissive policy (`"tenantId" = ANY (app_permitted_tenants(…))`). One future one-off rule in `generator/table-specific-rules.ts` that forgets it opens the table to every tenant, and nothing would catch it except part E's sweep. nestarc adds `tenant_context_guard_<table> AS RESTRICTIVE` to every table for exactly this. A restrictive guard is a second, independent lock: no permissive policy can widen past it.

### A.1 The guard

Generated per table, once, beside its permissive policies:

```sql
CREATE POLICY webhook_endpoint_tenant_boundary ON public."WebhookEndpoint"
  AS RESTRICTIVE
  FOR ALL
  USING      ((SELECT app_rls_bypass_on('WebhookEndpoint'))
              OR (SELECT app_current_tenant_id()) IS NULL
              OR "tenantId" = (SELECT app_current_tenant_id()))
  WITH CHECK ((SELECT app_rls_bypass_on('WebhookEndpoint'))
              OR (SELECT app_current_tenant_id()) IS NULL
              OR "tenantId" = (SELECT app_current_tenant_id()));
```

- `(SELECT …)` makes each call an InitPlan, run once per statement (ADR 093), so a row costs one text comparison against an indexed column.
- The bypass branch keeps every system operation exactly as it is: the registry scope (ADR 012) still decides which tables it reaches.
- The `IS NULL` branch is mode `bound` (Q1). When no tenant is bound, the permissive policies decide, as they do today. When one is bound (a tenant route, an API key's tenant), no policy can return another tenant's row.

### A.2 Declared per table, type-checked

| Mode | Guard | For |
|---|---|---|
| `bound` (default for a table with a `tenantId` column) | §A.1 | Every tenant table |
| `boundOrPlatform` | §A.1 plus `OR "tenantId" IS NULL` | Tables whose nullable `tenantId` marks platform-wide rows (the `apiKeyNullableTenant*` tables) |
| `bindingRequired` | `app_current_tenant_id() IS NOT NULL AND "tenantId" = …` (plus bypass) | Member-only tables, after Q1 and A.5 |
| `{ column }` | Same, on another column | `Tenant` itself (`id`), and any table whose tenant column has another name |
| `exempt` + reason | None | Only with a written reason, reviewed like a withheld privilege |

| File | Change |
|---|---|
| `prisma/security/table-policies.ts` | A `tenantBoundary` entry per table, next to its rules. A table with a `tenantId` column that omits it does not compile (a conditional type over `ColumnOf<Table>`) |
| `prisma/security/generator/policy-rules.ts` | Renders the three modes, one spelling |
| `prisma/security/generator/index.ts` | Writes the guard after each table's permissive policies; the existing "drop undeclared policies" cleanup covers renames |
| `prisma/security/__tests__/table-policies.spec.ts` | Fails when a tenant-column table has no boundary or an exemption without a reason |
| `prisma/rls/04-policies.sql` | Regenerated (`db:generate-security`), never hand-edited |

### A.3 What must be proven

| Check | Expect |
|---|---|
| `db:security-snapshot --compare docs/history/security-baseline-2026-11-18.json` | Only the new `*_tenant_boundary` policies differ. Policy count rises by the number of tenant tables (about 49) |
| Part E's sweeps, the RLS e2e suites (`runtime-role`, `permitted-scope-equivalence`, `tenant-permission-tightening`), then the full e2e suite | All green with no test changed. A failure means a real path relied on reading across tenants while bound: fix it at the owning layer, never by exempting the table |
| A new mutation test | Temporarily generate one deliberately broad permissive policy (`USING (true)`) on a tenant table in a throwaway database: the sweep must still find no leak while bound. This proves the guard, not just its presence |
| `pnpm --filter @workspace/api db:security-benchmark` | Overhead under 10% on top of ADR 093's numbers. Record the measurement in the ADR |

### A.4 Risks

| Risk | Mitigation |
|---|---|
| A trigger or `SECURITY DEFINER` function writes a row for another tenant while the session is bound (the data-change capture trigger, the account erasure functions) | The full e2e suite plus `db:security-snapshot` catch it. The fix is a system operation with a registry scope, never an exemption |
| Platform staff with a `SupportAccessGrant` read across tenants | They work on a tenant route, so they are bound to that one tenant. Expected and correct |
| Production apply drops a policy | Not possible: this only adds policies, and `db:apply-security` in production already refuses drops without `--allow-policy-drops` |

### A.5 Then: `bindingRequired`, derived rather than hand-picked (Q1, approved)

**The subtlety.** With no tenant bound, `app_permitted_tenants` returns *every* tenant the user is an active member of (`app_current_tenant_id() IS NULL OR …`). So an unbound member session can read several tenants' rows at once through the permission policies. That is intended for a few reads, like listing my tenants for the tenant switcher, and is a needless door everywhere else.

**The proposal.** Each reusable rule in `generator/policy-rules.ts` declares who it can admit when no tenant is bound:

| Rule kind | Admits unbound | Examples |
|---|---|---|
| Public | Anyone | `readableByAll`, the marketplace reward read |
| Owner / customer | The row's own person | `ownerRead`, `ownerOrSystem`, the customer side of claims |
| Member / permission | A member, across all their tenants | `tenantMemberOrSystem`, every `permitted(…)` rule |
| System | Only an allowlisted operation | `system*` |

From that, the generator computes each table's default mode:

- **Only member and system rules:** `bindingRequired`, so a member must be on a tenant route.
- **Any public or owner rule:** `bound`.
- **Anything else:** an explicit `tenantBoundary` with a written reason. The test lists every override so review sees them.

Nobody hand-picks 49 modes, and a new table gets the right one the day it lands.

**How it is proven.** Turn it on in a branch and run the full e2e suite. Each failure is one of two things:

- A real bug: a member read that should have been on a tenant route. Fix the route.
- A genuine unbound member read, like the tenant switcher. Give that table a `bound` override with the reason.

A path the tests miss fails closed in production: an empty list, never another tenant's rows. Then repeat the A.3 checks.

**Delivery:** ADR 098 *Restrictive tenant boundary* (amends ADR 090), with its cover (`pnpm docs:covers adr/098-…`). Update `docs/technical/database/adding-a-table.md` (one more line per table) and `docs/technical/database/rls-coverage.md`.

---

## Part B — a database doctor

**Why.** nestarc's `doctor` audits the *applied* database through the real runtime role, not just the generated SQL. Our boot proof checks that `app_runtime` exists and is neither `SUPERUSER` nor `BYPASSRLS`, and that every table enables and forces RLS. It does not check the following, and each can silently undo RLS:

| Check | Why it matters | Where it goes |
|---|---|---|
| B.1 No runtime role (`app_runtime`, `app_enumerator`, `app_retention`, `app_erasure`, `analytics_consumer`, `app_backup`: the roles `roles.ts` declares) can **reach** a superuser, `BYPASSRLS` or table-owning role through `pg_auth_members` (recursive). Members are declared in `roles.ts` and nothing else is allowed | `SET ROLE` to a more powerful role it belongs to escapes RLS without any attribute on the role itself | Boot proof (catalog only, cheap) |
| B.2 No runtime role **owns** an application table | The owner can `ALTER TABLE … DISABLE ROW LEVEL SECURITY` | Boot proof |
| B.3 Runtime roles hold none of `TRUNCATE`, `REFERENCES`, `TRIGGER` on any table, and exactly the withheld privileges are missing | RLS does not apply to `TRUNCATE`. Today it simply is not granted, and nothing checks that it stays that way | Boot proof; `withheld-privileges.ts` stays the one list |
| B.4 Every tenant table has the part A boundary policy, with the generated text | A hand `DROP POLICY` in production would not be noticed until the next apply | Boot proof (presence), doctor (exact text) |
| B.5 Every table with a `tenantId` column has an index whose first column is `tenantId` (49 such indexes exist; nothing requires one) | Without it every RLS check is a sequential scan, an outage under load | The doctor (Go, B.7a), and a unit test over `schema.prisma` so it fails before a migration exists |
| B.6 The pooled login role (`app_pooled_login`, connection-pooling doc) is `NOINHERIT`, defaults to `app_runtime`, and is a member of nothing else | A statement outside a transaction would run unrestricted | The doctor (Go, B.7a) |
| B.7 Read-only two-tenant probe through the runtime role: no context sees no rows, A sees none of B's, and the settings are empty after commit and rollback. **Inconclusive, and exit 1, when a tenant has no visible row** | The same probe as DB-001/002/005, but against a real deployed database, not a fixture | `security-doctor --active --tenant-a … --tenant-b …` |

### B.7a The doctor is written in Go (owner, 2026-11-23)

A single static binary that talks only to PostgreSQL. Ops can run it on any server without Node, and it never runs inside the API's request. The boot proof stays TypeScript, because it runs inside the API at startup.

| Concern | How |
|---|---|
| Where | `apps/security-doctor/`, its own Go module (`go.mod` pins the Go version and `toolchain`). Standard library plus `pgx` only; every further dependency needs a reason in the README |
| Command | `security-doctor [--active] [--tenant-a … --tenant-b …] [--json]`, also run as `pnpm --filter @workspace/security-doctor doctor`. Exit codes like nestarc: 0 healthy, 1 finding or inconclusive, 2 usage or connection error. Credentials only from `DATABASE_URL`, never a flag |
| What "correct" means, in one place | The expected state (declared roles and their members, withheld privileges, the generated boundary policy text, tenant tables) is written by `db:generate-security` as `prisma/rls/manifest.json`, beside the SQL files. Committed, and checked by `db:check-security` like the SQL. The doctor reads the manifest; it never re-declares roles or policies in Go. The TypeScript declarations stay the only source |
| The overlap with the boot proof | B.1–B.4 are checked both at boot (TypeScript) and by the doctor (Go). A **parity test** runs both against every deliberately broken database in the acceptance set and requires the same findings, so the two cannot drift |
| Quality gate | `apps/security-doctor/package.json` wraps `gofmt -l` (format), `golangci-lint` (lint), `go vet` (typecheck) and `go test -cover` (test, 95% statement coverage) so the existing turbo `format`, `lint`, `typecheck` and `test` commands run them. Lint-staged and pre-commit gain `*.go`. Tests sit beside the code as `_test.go`: Go's own convention, the one exception to the `__tests__/` folder rule, scoped to Go code |
| Go code rules | No `any` / `interface{}`, no unchecked type assertions, errors wrapped and returned, never panics for control flow, explicit exit codes. A one-time `golangci-lint` config, approved with the plan |
| Integration tests | Against the same throwaway databases `ci:local` already creates, never the dev database |

| File | Change |
|---|---|
| `src/platform/infrastructure/database/runtime-role-proof.ts` | B.1–B.4 as new facts and failures; the boot still refuses to serve on any failure |
| `src/platform/infrastructure/database/__tests__/runtime-role-proof.spec.ts` | One failing-fact case per new check, plus the healthy case |
| `prisma/security/generator/manifest.ts` (new) + its test | Writes `prisma/rls/manifest.json`; `db:check-security` compares it like the SQL files |
| `apps/security-doctor/` (new Go module) | `main.go`, `internal/checks` (B.1–B.7, one file per check), `internal/probe` (the active probe), `internal/manifest`, `internal/report` (text and `--json`), `_test.go` beside each, README in the `rules/14` shape |
| `packages/tooling` (ci-local, pre-commit, lint-staged) | Runs the doctor on the throwaway CI database after `db:apply-security`; runs the parity test; formats and lints `*.go` |
| `docs/runbooks/` | "Doctor reports a finding": what each finding means and the fix |

### B.8 Where the doctor runs (Q3: yes, every deploy)

| When | How | On a finding |
|---|---|---|
| Every push (CI and `ci:local`) | On the throwaway database, after `db:apply-security`, with `--active` against the two-tenant fixture | Build fails. Inconclusive also fails here, because the fixture must have rows (part E) |
| **Every release** (ADR 075) | A new `doctor` step in `packages/tooling/src/deploy/deploy-plan.ts` `buildSteps`, right after `migrate` and `reference data`, before `current` is switched. It connects with the **runtime** login (`shared/env/api.env`), not the migration login, because the point is to see what the API will see. Read-only | The release stops before the switch, so the old release keeps serving, and the deploy workflow fails loudly. Migrations stay applied (they are expand/contract, ADR 075), so the runbook says how to fix forward |
| After the switch | Already covered: the API's boot proof (B.1–B.4) fails readiness, and the release script's health check rolls back to the previous release | Automatic rollback |
| Daily | A server timer runs the Go binary (catalogue checks B.1–B.6, `--json`). A non-zero exit raises an operations alert through the same channel as ADR 068. This catches a hand change made on the server between deploys | Alert, no automatic action |

**The active probe in production, without test tenants.** As the migration login, the doctor counts rows per tenant per table. It picks, per tenant table, two tenants that both have rows. As the runtime role, bound to the first tenant, it confirms it sees none of the second's rows. It compares only counts and ids inside the server. No row content is printed, and the output is table names with pass, fail or inconclusive. A table where fewer than two tenants have rows is **inconclusive**: in production that is a warning in the deploy log, not a failure, because a young deployment legitimately has empty tables.

| File | Change |
|---|---|
| `packages/tooling/src/deploy/deploy-plan.ts` + its test | The `doctor` step, its env file and its position. The `build` step also builds the doctor as a static Linux binary (`CGO_ENABLED=0`) into the release folder, so the server needs no Node to run it. The pinned Go toolchain is added wherever the release is built |
| Server provisioning + `docs/technical/operations/` | The daily timer and its alert hook |
| `packages/tooling/src/deploy/release-cli.ts` | Runs it before the switch; output goes to the deploy log |
| `docs/technical/operations/digitalocean-deployment.md` | The new step, and what to do when it stops a release |

**Acceptance.** Each check has a test that makes it fail on a deliberately broken throwaway database (a granted `TRUNCATE`, a role grant to a `BYPASSRLS` role, a dropped boundary, a missing index). Healthy on a fresh database and on the dev database (read-only: the doctor never writes, and never migrates or seeds the dev database).

---

## Part C — field-level rules (decision first, Q2)

**Why.** The CASL article shows a customer who may change `note` but not `total`, and only while the order is `pending`. `permittedFieldsOf` tells the UI which inputs to enable. We have no field-level concept. Today each route's Zod DTO decides which fields a request may carry, so "who may change which field" is implicit per route, not declared per permission.

| Option | Enforced by | Verdict |
|---|---|---|
| 1. Status quo: one DTO per route verb (ADR 092) | API | Enough while no record needs per-role fields. **Recommended until Q2 says yes** |
| 2. Fields declared per catalogue verb (e.g. `ORDER.UPDATE_PRICE`), projected to a Zod `.pick` per capability, plus per-record `viewerCapabilities.fields` (the ADR 092 pattern) for the UI | API and UI | The CASL idea in our vocabulary. The frontend stays a projection (ADR 091): no conditions in the browser |
| 3. Option 2, plus a generated `BEFORE UPDATE` trigger per declared field: `NEW.x IS DISTINCT FROM OLD.x` requires `tenantId = ANY (app_permitted_tenants(resource, field verb))` | Database too | Keeps "the database is the main enforcer" for fields. Generated from `table-policies.ts` like everything else. **Recommended shape when a consumer exists** |
| 4. PostgreSQL column `GRANT`s | Database | Rejected: grants are per database role, not per tenant role or per record |
| 5. `@casl/prisma` `accessibleBy` | API | Rejected: a second rule engine beside RLS that would drift from it, and `@casl/prisma` 2.2.0 supports only Prisma 4–7 |

The article's other point, putting the condition in the write rather than load-then-check, already holds: RLS `USING` and `WITH CHECK` apply on every `UPDATE`.

### C.1 Decision (Q2): option 1, written down as a rule

Chosen over options 2 and 3 because every field-permission split the product has today is already a separate route (below), so a field engine would have no consumer. That would be the speculative abstraction rules/00 forbids. The trigger to revisit is in C.1.4.

The repository already has field-level rules. It expresses them as separate routes rather than a field map. A reward's content is `reward.update` (or a share of that reward), its audience and images need `reward.update` itself, publishing is `reward.publish`, and a member renames their own membership through a system operation that cannot touch role or status (ADR 092). Each field group is one route with one verb, which RLS checks in turn.

So the proposal is to write that down rather than build a new engine:

| Step | Change |
|---|---|
| C.1.1 | `rules/10-security-auth-authorization.md` gains "Fields that need different permissions are different routes, each with its own catalogue verb; one DTO never carries fields of two permissions." |
| C.1.2 | `rules/33-code-review-checklist.md` gains the check: an update DTO whose fields need different permissions is split |
| C.1.3 | The CASL article's `permittedFieldsOf` need (which inputs to enable) is already met per record by `viewerCapabilities` (ADR 092). Its use is documented as the pattern for a new record type |
| C.1.4 | Options 2 and 3 stay recorded here. Revisit only when a product needs one record whose fields differ by role **and** the field groups cannot be separate routes, for example a single form that must save atomically |

---

## Part D — tenant in observability

**Why.** nestarc tags logs, traces and events with the tenant, and propagates it over HTTP, Kafka, Bull and gRPC with a validator at each inbound boundary. Request logs already carry `tenantId`. What is unproven is everything outside a request.

| Step | Change | Files |
|---|---|---|
| D.1 | Prove that a BullMQ job's log lines carry the tenant from its **verified** `TenantJobContext` (never from the unverified payload). Fix at the job runner if they don't | `src/platform/infrastructure/jobs/`, with a test |
| D.2 | Same for inbox handlers and the analytics consumer: the tenant comes from the event (`readPlatformEventTenantId`), and their logs carry it | `packages/messaging/src/inbox/`, `apps/analytics-consumer/src/` |
| D.3 | Amend ADR 069 (accepted, not built) with the tenant rules below (Q4: keep tenant in metrics) | `docs/adr/069-in-house-application-observability.md` |
| D.4 | A unit test that the log redaction never removes `tenantId` and that `tenantSlug` is not logged where only the id is needed | `src/platform/infrastructure/nest-logging/__tests__/` |

### D.3 Tenant in metrics (Q4: decided, keep it in)

No metrics exist yet: ADR 069's collector stores metric points in PostgreSQL behind a port and is not built. So this is a contract written into ADR 069 before the first metric, not a migration.

| Rule | Why |
|---|---|
| `tenantId` is a **typed column** on every metric point, span, log line, job record and issue, not a free-form label. `NULL` means "platform / no tenant" and is shown as such, never dropped | Every view can filter and group by tenant, and the store can index it |
| Store the **id**, show the **name**: the slug and display name are looked up when a chart is drawn | Slugs change (`TenantSlugHistory`). An old point must still belong to the right tenant |
| Index `(tenantId, metric, time)` in the collector's tables. Retention stays ADR 069's 30 days for metric points | Per-tenant charts stay fast as tenants grow |
| ADR 069's series limit counts **per tenant per metric**, plus a global ceiling that raises an alert instead of silently dropping | One noisy tenant cannot use up every other tenant's series, and the dimension stays without risking the store |
| Tenant is a dimension, a person never is: no `userId`, email or IP as a metric dimension (ADR 077) | User ids are personal data and truly unbounded. They belong on a trace, which has retention and erasure, not a metric |
| Platform-level only: Admin and Platform Developer see every tenant's numbers. A tenant user never sees another tenant's (ADR 069 line 214). If merchants later get their own charts, those queries go through the tenant RLS path like any other tenant read | The tenant dimension must not become a cross-tenant read path |
| The `Metrics` API (`counter`, `gauge`, `summary`) fills `tenantId` from the request or verified job context automatically. A caller can't pass a tenant by hand | The same reason a client-sent `tenantId` gets a 400 (ADR 062): the tenant comes from the trusted context, never from a call site |

**Acceptance.** A failing job, an inbox handler and an analytics event each produce a log line with the right `tenantId`, proven by tests. ADR 069 carries the D.3 rules, and its build includes a test that a metric recorded inside a tenant request is stored with that tenant.

---

## 3. Order and size

| Order | Part | Depends on | Size |
|---|---|---|---|
| 1 | E: tests that cannot pass vacuously | nothing | Medium (mostly fixture rows) |
| 2 | A.1–A.4: restrictive boundary, mode `bound` | Q1, E | Medium |
| 3 | B: database doctor | A (checks B.4) | Medium |
| 4 | D: tenant in observability | nothing (can run beside A) | Small |
| 5 | A.5: `bindingRequired`, derived from the rules | A, Q1 | Small to medium (each e2e failure is a route to fix or a reason to write) |
| 6 | C.1: field rule written down | Q2 | Small (docs only) |

The full gate runs once, at the end: scoped checks while working (`db:check-security`, the RLS e2e specs, the affected unit tests), then the whole completion gate once when every part is done:

```bash
pnpm run format
pnpm run lint
pnpm run typecheck
pnpm run test
pnpm run test:e2e
pnpm run ci:local
```

Each finished part: ✅ its row in `enhancements.md` (🟡 partly; the rows are added when work starts), and a log entry in `docs/history/PROGRESS-<date>.md`.

## 4. Shortcuts and exceptions

None planned. In particular: no table exempted from the boundary to make a test pass, no hand-written SQL, no `--allow-policy-drops`, and the security baseline JSON is replaced only by a new dated snapshot, never edited.
