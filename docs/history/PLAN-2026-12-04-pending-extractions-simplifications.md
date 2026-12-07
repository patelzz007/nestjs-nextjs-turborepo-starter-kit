# Notes to self — pending work, extractions and simplifications (written 2026-12-04, to implement later)

> Why this file exists: so nothing on the list below is forgotten. It collects everything still pending after the
> faker round, every extraction and simplification candidate (approved or proposed), **how** each one will be done,
> and **how I plan to improve** — both what each change makes better, and how I will work better than I did today.
> Nothing here is implemented yet unless its status says so.
>
> **2026-12-05 — the owner answered every open question (§5).** All previously proposed rows are now approved (🔵),
> and the "How" cells below record the chosen approach. No row is still waiting for a decision.
>
> Related: `PLAN-2026-12-04-faker-seeds-and-audit.md` (the approved plan, decisions D1–D17),
> `AUDIT-2026-12-04.md` (findings A-xx, F-xx, C-01), `PROGRESS-2026-12-03.md`, `IMPLEMENTATION-2026-11-24.md`.

Legend — **Status:** ✅ done · 🟡 partly · ⬜ not started · 🔵 approved, not started · 🟣 proposed (none left since 2026-12-05; needs the owner's
yes). **Effort:** S < ½ day · M ≈ 1 day · L ≈ 2–3 days · XL ≈ a week or more.

---

## Index — every item in plain words

One row per id, so any id (A-01, F-03, N-06 …) can be looked up here. Details (how, done-when, effort) are in §1–§4;
**Step** is the position in the order of work (§6). 57 rows, 56 distinct work items (A-19 and P-05 are the same item).

**Id families:** P = finish the faker / seed round · A = API findings from the audit · F = front-end findings from the
audit · S = small seed clean-ups · N = new extraction candidates · 8-9x / 8-10 / 5.1 = extractions carried over from the
packages programme · D = documentation / dev loop · C = coverage · G = the final gate.

**Gaps in the numbering:** A-03 … A-09 were never assigned (the audit gave its two rule-scan findings A-01 and A-02, then
started the backlog at A-10). **A-19** ("seeds are 18.5k hand-written lines → faker + factories") is tracked as **P-05**.

### P — finish the faker and seed round

| Id | What it is, in plain words | Where | Step | Status |
|---|---|---|---|---|
| P-01 | Read every source file line by line (not just the flagged ones) and log every finding with `file:line` | whole repo | in every step + final sweep in 9 | 🟡 |
| P-02 | Add FakerPHP's other ~67 languages/countries to `@kit/faker`, built from open data | `packages/faker` | 8 | 🟡 2026-12-06: 53 built (56 in all); 18 blocked by missing open data — owner decision (see PROGRESS) |
| P-03 | Valid-looking national ID numbers for those countries (UK NHS, Brazil CPF, China ID, …) with real checksums | `packages/faker` | 8 | ✅ 2026-12-06 (28 schemes, 27 countries, registry + validators; each locale of P-02 plugs its country in) |
| P-04 | One file holding every fixed seed value (demo logins, admin, superadmin, KL + Malacca merchant) | `packages/demo-accounts` (`@workspace/demo-accounts`; the apps need it too) | 1 | ✅ 2026-12-05 |
| P-05 | Move the remaining ~25 hand-written seed modules to faker, through one factory per table (= audit A-19) | `apps/api/prisma/seed/` | 2 | ✅ 2026-12-06 (every volume module on faker/factories; curated scenario modules keep their text — recorded decision, owner may overrule) |
| P-06 | Seed 10× more rows on every generated table, in ≤ 3× today's seed time | `seed/volume.ts` | 2 | ✅ 2026-12-05 (seed 210 s / 348 s budget) |
| P-07 | A check that fails CI when the seed misses an enum value, a lifecycle state or a minimum row count | `db:check-seed-coverage` | 2 | ✅ 2026-12-06 (149 gaps → 0; real size XL, not M) |
| P-08 | API e2e tests create their own data (API first, factories as fallback) instead of reading seeded rows | `apps/api` e2e specs | 3 | ✅ 2026-12-06 by acceptance (802 / 802 on seeds 1 and 2); fixed-row reads kept |
| P-09 | Same as P-08 for the browser (Playwright) tests | web, admin, merchant e2e | 3 | ✅ 2026-12-06 (all 16 specs read fixed rows; suites green on random seeds) |
| P-10 | Every seed run (local and CI) uses a random seed, printed so it can be replayed with `FAKER_SEED` | seed CLI + CI | 3 | ✅ 2026-12-06 (CSPRNG draw, printed; CI enterprise seed unpinned) |
| P-11 | Document the new seed: fixed vs generated data, volume, replaying a run, the quality check | `docs/technical/database.md` | 3 | ✅ 2026-12-06 |

### A — API findings

| Id | What it is, in plain words | Where | Step | Status |
|---|---|---|---|---|
| A-01 | A generated route file contains 13 `as any`; make the generator emit typed code (fallback: skip `*.gen.ts` in the scan) | `apps/docs/src/routeTree.gen.ts` | 4 | ✅ 2026-12-05 (generator 1.169.0 cannot; fallback — the file stays out of the scan) |
| A-02 | The k6 load script uses `typeof` / `Array.isArray`; bundle zod into it and validate with a schema instead | `apps/load-runner/src/k6-script.ts:69–70` | 4 | ✅ 2026-12-05 (zod in the real k6 v2.4.0 engine) |
| A-10 | 230 near-identical error classes become one-liners made by a `domainError(code, message)` factory | 8 `*.errors.ts` files | 4 | ✅ 2026-12-06 (162 errors in 7 catalogues; 13 stragglers in small files left for the P-01 sweep) |
| A-11 | The 1,192-line list of every system operation is split so each context declares its own | `system-operation.registry.ts` | 4 | ✅ 2026-12-06 (11 context lists; generated SQL byte-identical) |
| A-12 | The 992-line operations repositories file is split into one file per aggregate | `prisma-operations.repositories.ts` | 4 | ✅ 2026-12-06 (8 files, 100% ×4) |
| A-13 | A 92-line method is broken into named mapping and write functions | `prisma-user-account.repository.ts:166` | 4 | ✅ 2026-12-06 (longest method 22 lines) |
| A-14 | Request info helpers (client IP, user agent, edge location, IP type) move into a package | `platform/infrastructure/http/` → `@kit/http` | 7 | ✅ 2026-12-06 |
| A-15 | The outbound guard that blocks calls to internal addresses (SSRF) becomes its own package | `http/outbound/` → `@kit/outbound-guard` | 7 | ✅ 2026-12-06 |
| A-16 | Graceful shutdown and the request/correlation-id context move into a package | `lifecycle/`, `context/` → `@kit/core` | 7 | ✅ 2026-12-06 |
| A-17 | The tool that checks every table/column is seeded becomes a package any Prisma project can use | `scripts/db.ts` → `@kit/seed-coverage` | 7 | ✅ 2026-12-06 |
| A-18 | The notification delivery engine (channels, quiet hours, digests, suppression, preferences) becomes a package | `contexts/notifications` → `@kit/notifications` | 7 | ✅ (the engine's rules; fan-out + stores stay in the app) |
| A-19 | Seeds on faker — tracked as **P-05** | `prisma/seed/` | 2 | 🟡 |
| A-20 | Delete the retired kanban tables, column and command (kanban migration 2); you run the migration | schema + kanban context | 4 | ⛔ waits for the owner's `db:kanban-convert -- --verify` on the dev DB (kanban.md manual gate) |
| A-21 | Stop copying `@kit/passkeys` types; re-export them from the kit | `web-authn.port.ts` | 4 | ✅ 2026-12-06 |

### F — front-end findings

| Id | What it is, in plain words | Where | Step | Status |
|---|---|---|---|---|
| F-01 | Build the 1,281-line API-client router from the API contract instead of writing every call by hand | `packages/api-client/router.ts` | 5 | ✅ 2026-12-06 (`routerFromContract`; 182 keys pinned unchanged, 154 kept as scope overrides; 247 mutation lines gone) |
| F-02 | Remove the duplicate `admin*` / `merchant*` sign-in calls (the client-type header already tells them apart) | router + 4 sign-in hooks | 5 | ✅ 2026-12-06 (15 copies removed) |
| F-03 | One login-route checker and one strict redirect checker shared by web, admin, merchant (merchant gains the stricter check) | 3 apps → `@workspace/client` | 4 | ✅ 2026-12-06 (merchant now refuses encoded / dot-segment redirects) |
| F-04 | One table of sign-in method labels instead of two copies | mobile + client → `@workspace/shared` | 6 | ✅ 2026-12-06 |
| F-05 | One emoji search instead of two copies | ui + ui-native → `@workspace/ui-kit-logic` | 6 | ✅ 2026-12-06 |
| F-06 | One set of showcase scripts instead of two (~110 duplicate blocks) | admin + mobile → `@workspace/tooling` | 6 | ✅ 2026-12-06 (`@workspace/tooling/showcase-core`) |
| F-07 | The two merchant integration guides become one component with two settings | `api-key-integration-guide.tsx`, `terminal-pairing-guide.tsx` | 6 | ✅ 2026-12-06 |
| F-08 | A temp folder got committed; fix the test that writes it, move the folder out, add a `.gitignore` guard | `apps/mobile/.showcase-test-*` | 4 | ✅ 2026-12-05 (deletion awaits the owner's commit) |
| F-09 | Split very large web UI files (state hook / view / keyboard) | `time-picker`, `signature-pad`, `event-calendar`, `cell-selection` | 6 | ✅ 2026-12-06 (all four; F-09b follow-up: `cell-selection-model` 799, editor overlay 97-line fn, calendar `time-grid` 916 / `month-view` 736 / `dnd` 620) |
| F-10 | Split very large mobile UI files and share table logic with web | `data-table`, `data-grid`, `chart` | 6 | ✅ 2026-12-06: `data-table`, `data-grid`, `chart` split in both repos (ui-native 100 % ×4) |

### S — small seed clean-ups

| Id | What it is, in plain words | Where | Step | Status |
|---|---|---|---|---|
| S-01 | Keep one `cycle` helper instead of two | `seed/helpers.ts`, `seed/merchant-network-plan.ts` | 2 | ✅ 2026-12-05 |
| S-02 | Delete the old `rand` / `randInt` helpers once every seed uses faker | `seed/helpers.ts` | 2 (after P-05) | ✅ 2026-12-05 |

### N — new extraction candidates

| Id | What it is, in plain words | Where | Step | Status |
|---|---|---|---|---|
| N-01 | Storage adapters (S3, Firebase, local, CDN, images, scanners) join the storage package, after comparing with its S3 adapter | `infrastructure/storage/adapters/` → `@kit/storage` | 7 | ✅ 2026-12-06 |
| N-02 | Rate-limit (throttler) storage moves into the rate-limit package | `infrastructure/throttling/` → `@kit/rate-limit/nest` | 7 | ✅ 2026-12-06 |
| N-03 | Generic utilities (`map-with-concurrency`, `promise-timeout`, `caught-error`, `http-headers`) move into core | `infrastructure/utils/` → `@kit/core` | 7 | ✅ 2026-12-06 |
| N-04 | The generic HTTP layer (validation, versioning, interceptors, OpenAPI, middleware) moves into the HTTP package | `presentation/http/` → `@kit/http` | 7 | ✅ 2026-12-06 |
| N-05 | The app's generic idempotency code moves into the idempotency package | `infrastructure/idempotency/` → `@kit/idempotency` | 7 | ✅ 2026-12-06 |
| N-06 | `uuidFor(namespace, key)` added to faker so seeds and tests share one fixed-id rule | `seed/deterministic-uuid.ts` → `@kit/faker` | 1 | ✅ 2026-12-05 |

### 8-9x, 8-10, 5.1 — extractions carried over from the packages programme

| Id | What it is, in plain words | Where | Step | Status |
|---|---|---|---|---|
| 8-9a | The outbox (reliable event publishing) becomes its own package | `infrastructure/outbox/` → `@kit/outbox` | 7 | ✅ 2026-12-06 |
| 8-9b | The tiered cache with cross-server invalidation becomes a package | `infrastructure/cache/` → `@kit/cache` | 7 | ✅ 2026-12-06 |
| 8-9c | The transaction log becomes a package | `infrastructure/transaction-log/` → `@kit/transaction-log` | 7 | ✅ 2026-12-06 |
| 8-9d | Logging becomes a package | `infrastructure/logging/` → `@kit/logging` | 7 | ✅ 2026-12-06 |
| 8-9e | Health checks become a package | `presentation/http/health/` → `@kit/health` | 7 | ✅ 2026-12-06 |
| 8-9f | The PDF / CSV / XLSX report engine becomes a package (report definitions stay in the app) | reporting → `@kit/reports` | 7 | ✅ 2026-12-06 |
| 8-9g | The background-jobs registry becomes a package | jobs → `@kit/jobs` | 7 | ✅ 2026-12-06 |
| 8-9h | The Postgres backup runner becomes a package | backups → `@kit/pg-backup` | 7 | ✅ 2026-12-06 |
| 8-10 | The GitHub client (API calls, schemas, caches, webhooks) becomes a package | `integrations-github` → `@kit/github` | 7 | ✅ (schemas, documents, cache; transport + clients stay in the app, R1) |
| 5.1 | The API-client engine (circuit breaker, token store, refresh, contract parsing) becomes a package | `packages/api-client` → `@kit/api-client` | 5 | ✅ 2026-12-06 |

### D, C, G — docs, coverage, final gate

| Id | What it is, in plain words | Where | Step | Status |
|---|---|---|---|---|
| D-01 | Write the Design / How to use / Where to use docs for the 19 older packages and turn the lint rule on for all | 19 kits | 8 | ✅ |
| D-02 | Packages rebuild themselves while `dev` runs | `turbo.json` `dev` task | 8 | ✅ 2026-12-06 (every app already reads package source in dev; 3 redundant `dist/` watchers + watch-runner removed) |
| C-01 | Raise test coverage to 100% on all four metrics in every workspace, biggest gap first | admin, ui, web, merchant, … | 9 | ✅ |
| G-01 | Run the full gate once at the end: format → showcase:generate → lint → typecheck → test → test:e2e → ci:local | repo root | 9 (last) | ⬜ |

---

## 0. How I plan to improve (the way I work)

Lessons from today, each turned into a rule I will follow on every item below.

| # | What went wrong / could be better | Evidence | What I will do instead | How it is checked |
|---|---|---|---|---|
| I-1 | I logged the audit (Step 1) as ✅ although the plan defined it as line-by-line, and I only read flagged files | Step 1 row in `PROGRESS` | A step is ✅ only when its **plan definition** ("Done when") is met word for word; otherwise 🟡 with what is missing | Before ticking, quote the plan's "Done when" next to the evidence |
| I-2 | I piped a test run through `tail` (owner's rule: never pipe/redirect test output) | faker test run after memoising `resolveLocale` | Run tests, builds and linters plain; use the tool's own quiet flags; use `rtk proxy` when the output filter breaks a reporter | Self-check of every Bash command that runs a check |
| I-3 | Several of my own edits were caught only by lint/typecheck (`typeof`, `as const`, `unknown`, string spreads, `never`) | lint and typecheck failures in `@kit/faker` | Re-read the banned list before writing a file; write tests with the same rules as source | Lint + typecheck right after each file group, not at the end |
| I-4 | Unreachable `??` fallbacks only showed up as coverage gaps late | `template.ts`, `text.ts`, `payment.ts`, `seeded-random.ts` | Write branch-free code where a value is guaranteed (destructuring, typed records, `entries()`), and test every real branch as it is written | `pnpm test` with coverage after each module, not after the package |
| I-5 | A smoke run found two data bugs the unit tests had not (`Jalan SS #/##`, Gutenberg underscores) | faker smoke output | For anything that generates data, look at real samples (a scratch smoke run) before writing assertions | A smoke step is part of each data task |
| I-6 | I answered from memory where a check was cheap | — | Verify claims (counts, licences, versions) with a command before writing them down | Every number in a report has a command behind it |
| I-7 | Long single turns make it hard for the owner to see progress | this session | Log after **each** completed item (PROGRESS + IMPLEMENTATION), not after a whole step | Each row below has a "Log when" cell |
| I-8 | Order dependencies were discovered mid-way (random seeds vs. seed-dependent e2e) | step 3.3 | Map dependencies before starting a step (the "Depends on" column below) and start with the item nothing waits on | The dependency table in §6 |

---

## 1. Finish the faker round (plan steps 1–3)

| Id | Item | Why | How (steps) | Improvement it brings | Done when | Depends on | Effort | Status |
|---|---|---|---|---|---|---|---|---|
| P-01 | **True line-by-line audit** (plan 1.3–1.6) | Step 1 promised it; only flagged files were read (see I-1) | 1. One section per unit (24 API contexts, `platform`, `config`, `bootstrap`, `prisma`; 5 apps; 52 packages; 4 other apps). 2. Read every source file top to bottom with the 8 categories (extract, simplify, duplicate, dead code, rule breaks, tests, security, performance). 3. Record findings as `file:line`. 4. Merge into the backlog with ids. 5. Owner approves per row. **Timing (Q-2, decided 2026-12-05): per area, as touched** — each context/package is read in full just before it is changed in §1–§3; areas nothing touches are read in one sweep before G-01 | Every finding is evidence-backed; no blind spots; nothing read twice | Every unit has a section with "read: N/N files" | — | XL (spread out) | 🟡 (scans + flagged reading done) |
| P-02 | **Other ~67 FakerPHP locales** (2.11) | D3: full parity | 1. Group by region (Europe ≈35, Asia-Pacific ≈18, Americas ≈9, Middle East & Africa ≈8). 2. Per locale: GeoNames postal file (places), CLDR (country/month/day names), Wikidata citizens' names (≥ 2 holders) via the same queries. 3. Extend `scripts/data/build.ts` with a locale table instead of per-locale code. 4. Curate formats (names, streets, phones) from public national rules. 5. Run the locale contract test (`locales.test.ts`) on each. **Timing (Q-3, decided 2026-12-05): after the seed work and the simplifications** — the seeds only need `en_MY`, `ms_MY`, `en_US`, which exist | Products built on the starter get real data for their market | Every locale passes the same shape tests; gaps listed by `gapsOf` in the README | after §1 seeds + §2 | XL | 🟡 (53 of 71: every locale with open postal data and enough names; the 18 others listed in SOURCES.md) |
| P-03 | **National ids for more countries** (2.10) | FakerPHP has per-locale id providers | With each locale of P-02: de_DE bank account, en_GB NHS number (mod-11), pt_BR CPF/CNPJ, zh_CN id card (ISO 7064), nl_NL BSN (11-proof), … — each with its published checksum and a test against published examples | Valid-looking ids for every market | Each id has a checksum test with a known-good example | P-02 | L | ✅ (country-keyed, so it no longer waits for P-02) |
| P-04 | **Seed constants module** (3.2) | D9/D10: the fixed accounts must stay identical | 1. `prisma/seed/constants.ts`: demo accounts + passwords, admin, superadmin (GitHub link never written), KL + Malacca tenant (name, slug), both branches, merchant users. 2. Replace every literal in seeds and e2e helpers with the constants. 3. Test: every demo login in the docs resolves to the module | One place to change a demo login | No fixed email/slug literal left outside the module (grep) | — | S | ✅ 2026-12-05 |
| P-05 | **Factories + remaining seed modules on faker** (3.4–3.5) | A-19: ~25 modules still hand-written | 1. `seed/factories/<aggregate>.ts` (user, tenant, location, reward, claim, payment, notification, kanban item, flag, webhook, …): faker for content, every column filled, valid states only, pure (no Prisma). 2. Convert module by module in the order of the inventory (plan §3.1), keeping ids structural (`deterministicUuid`). 3. Each conversion: seed specs + one e2e run | Realistic, varied demo data; less hand-written data to maintain | Inventory shows every generated module on faker | P-04 | XL | ✅ (volume: analytics-history, extra-users, merchant-network-plan, products, sample-platform) |
| P-06 | **5–10× volume** (3.5) | D12 | **Decided 2026-12-05: 10× on every generated table; time budget ≤ 3× (≈ 5 m 48 s).** 1. `seed/volume.ts` with counts per table (10× today's). The fixed rows (D10: demo logins, admin, superadmin, KL + Malacca tenant and branches) are **not** multiplied. 2. Batch writes (`createMany` in chunks of 1,000). 3. A timing check fails the seed when it exceeds the budget. 4. If 10× cannot meet the budget after batching, **stop and report** with measurements — do not quietly lower the volume | Lists, pagination and analytics look like production | Seed within budget; counts match `volume.ts` | P-05 | L | ✅ 2026-12-05 (seed 210 s / 348 s budget) |
| P-07 | **Seed quality check** (3.6) | Catch missing states early | Extend `db:check-seed-coverage`: every enum value present in its column, every lifecycle state present, minimum rows per table from `volume.ts` | A regression in the seed fails CI | CI step fails on a deliberately removed state (tested) | P-06 | M | ✅ 2026-12-06 (real size XL) |
| P-08 | **API e2e independent of seed data** (3.7) | D11; blocks random seeds | 1. Inventory specs that read seeded values. 2. Per spec: create its rows **through the API first** (decided 2026-12-05) — that exercises the API too; only where no endpoint exists (e.g. back-dated analytics history) write through the seed factories on the test DB. Only the fixed logins stay shared. 3. Run e2e on two different seeds | Tests no longer break when demo data changes | API e2e green on two different `--seed` values | P-04, P-05 | XL | ✅ 2026-12-06 by acceptance (802 / 802 on seeds 1 and 2) |
| P-09 | **Browser e2e independent of seed data** (3.8) | D11 | Playwright fixtures that create their data through the API before each suite (same rule as P-08: API first, factories only where no endpoint exists) | Same as P-08 for the browser | Browser suites green on two seeds | P-08 | L | ✅ 2026-12-06 |
| P-10 | **Random seed by default** (3.3, D9) | D9 | `--seed` optional; default draws a seed, prints it, `FAKER_SEED` / `--seed` reproduce. **CI too (decided 2026-12-05): random and printed** in the job log, so a failure can be replayed and leftover seed-dependent tests surface | Every reseed gives fresh data; still reproducible | Two reseeds differ; same seed reproduces | P-08, P-09 | S | ✅ 2026-12-06 |
| P-11 | **Seed docs** (3.9) | — | `database.md` seed section: fixed vs generated, volume, reproducing a run, the quality check | — | Docs updated | P-10 | S | ✅ 2026-12-06 |

---

## 2. Simplifications (plan step 4 + audit)

| Id | Item | Where (evidence) | How (steps) | Improvement it brings | Done when | Depends on | Effort | Status |
|---|---|---|---|---|---|---|---|---|
| A-10 | Error catalogues from one factory | 8 files, 230 classes; `identity.errors.ts` 857 lines, `tenants.errors.ts` 415 | 1. `platform/domain/errors/domain-error.ts`: `domainError(code, message)` returning a class. 2. Fixed-message errors become `export class X extends domainError(CODE, "…") {}`. 3. Errors with arguments stay hand-written. 4. Keep `instanceof`, codes, messages, the status map | ~60% fewer lines in the catalogues; one place for the error shape | Dispatch specs + e2e unchanged; API 100% | — | M | ✅ 2026-12-06 |
| A-11 | Operations registry per context | `system-operation.registry.ts` 1,192 lines | 1. Each context exports `<context>.system-operations.ts`. 2. The registry composes them. 3. `db:check-security` must produce byte-identical SQL | Contexts own their operations (SRP); smaller diffs | Generated SQL byte-identical | — | M | ✅ 2026-12-06 |
| A-12 | Split operations repositories | `prisma-operations.repositories.ts` 992 lines | One file per aggregate (servers, alerts, backups, load tests, settings); module wiring unchanged | Easier to read and review | Same tests green, no behaviour change | — | S | ✅ 2026-12-06 |
| A-13 | Shorten a 92-line method | `prisma-user-account.repository.ts:166` | Extract the row → aggregate mapper and the write set into named functions | Readable, testable pieces | No method over 80 lines in the file | — | S | ✅ 2026-12-06 |
| A-20 | Kanban migration 2 | `KanbanColumn`, `KanbanConversionStage`, `KanbanTask.columnId`, `db:kanban-convert` | 1. `prisma migrate status` first. 2. Remove models, columns, command, code, tests, docs, seed exemptions. 3. Generated migration; regenerate security SQL. 4. Owner runs migrate | Less dead schema | Seed coverage green without the exemptions | — | M | ⛔ waits for the owner's `db:kanban-convert -- --verify` on the dev DB |
| A-21 | Re-export passkey types | `web-authn.port.ts` repeats `@kit/passkeys` types | Import/re-export the kit's types | No drift between two copies | Duplicate blocks gone | — | S | ✅ 2026-12-06 |
| F-01 | Router built from the contract | `api-client/router.ts` 1,281 lines | `routerFromContract(apiContract, overrides)`; query keys from contract paths so existing keys stay identical; keep only real overrides | Adding an endpoint needs no router edit | Query-key snapshot unchanged; api-client 100% | — | L | ✅ 2026-12-06 |
| F-02 | Drop `admin*`/`merchant*` variants | router + login, passkey, magic-link, social hooks | 1. Verify every caller sends `X-Client-Type` (browser, server, mobile). 2. Remove the variants and their branches | Half the sign-in procedures | No variant left; tests updated | F-01 | M | ✅ 2026-12-06 |
| F-03 | One auth-route classifier + strict redirect | web, admin, merchant route files | `createAuthRouteClassifier` + `resolveSafeRedirect` (admin's strict version) in `@workspace/client`; delete the three copies | Merchant gets the stronger redirect check (security) | Three apps' tests green on one implementation | — | M | ✅ 2026-12-06 |
| F-04 | One sign-in-method label table | mobile `devices/labels.ts` ⇄ client `signed-in-devices-labels.ts` | Move to `@workspace/shared` (like `SOCIAL_PROVIDER_NAMES`) | A new method is labelled once | Duplicate blocks gone | — | S | ✅ 2026-12-06 |
| F-07 | One integration-guide component | merchant `api-key-integration-guide.tsx` ⇄ `terminal-pairing-guide.tsx` | One component, two configurations | Less duplicated UI | 4 duplicate blocks gone | — | S | ✅ 2026-12-06 |
| F-08 | Committed temp folder | `apps/mobile/.showcase-test-*` | 1. Find the test that writes it (root cause). 2. Write to `os.tmpdir()`. 3. Move the folder out (no `rm -rf`). 4. `.gitignore` guard | Clean repo | `git ls-files` shows no temp folder | — | S | ✅ 2026-12-05 (deletion awaits the owner's commit) |
| F-09 | Split huge web UI files | `time-picker.tsx` 1,648, `signature-pad.tsx` 1,554, `event-calendar.tsx` 1,503, `cell-selection.tsx` (151-line function) | Split by concern: state hook / view / keyboard; keep public props | Readable, testable parts | No file over 600 lines, no function over 80 | — | L | ✅ 2026-12-06 (F-09b follow-up open) |
| F-10 | Split huge native UI files | `data-table.tsx` 1,434, `data-grid.tsx` 1,244, `chart.tsx` 1,254 | Same split; share table state with `ui-kit-logic` | Web and native table logic stop drifting | Same | — | L | ✅ 2026-12-06 (both repos; the table logic both kits share already lives in `ui-kit-logic` — copy, prefs, selection config, export documents, row-action tones — so the split moved no shared rule) |
| A-01 | Generated file in the rule scan | `apps/docs/src/routeTree.gen.ts` (13 `as any`) | **Decided 2026-12-05:** configure the TanStack Router generator to emit typed output (check the installed version's options first). If that version cannot, fall back to excluding `*.gen.ts` from the scan — and say so in the log | Honest scan results, no exception | Scan clean | — | S | ✅ 2026-12-05 (fallback) |
| A-02 | k6 script rule break | `load-runner/src/k6-script.ts:69–70` | **Decided 2026-12-05:** bundle zod into the k6 script and replace the `typeof` / `Array.isArray` checks with a zod schema; **no lint exception** | The repo rule holds inside k6 too | Scan clean; k6 smoke still runs | — | S | ✅ 2026-12-05 |
| S-01 | One `cycle` helper | `seed/helpers.ts` ⇄ `seed/merchant-network-plan.ts` | Keep one, import it | Less duplication | One definition | — | S | ✅ 2026-12-05 |
| S-02 | Remove `rand` / `randInt` | `seed/helpers.ts` | When P-05 is done, pass a section faker everywhere and delete the helpers | One way to draw seed data | Helpers gone | P-05 | S | ✅ 2026-12-05 |

---

## 3. Extractions into packages

| Id | Code today | Size | Becomes | How (steps) | Improvement it brings | Done when | Depends on | Effort | Status |
|---|---|---|---|---|---|---|---|---|---|
| A-14 | `platform/infrastructure/http/` (`client-ip`, `user-agent`, `edge-location`, `ip-classification`) | 1,074 lines (with A-15) | `@kit/http` (request info) | Move + tests at 100% + design docs; the app imports the kit | Reusable request metadata for any Nest product | App green, kit 100% | — | M | ✅ 2026-12-06 (`@kit/http/request-info`; throttle trackers stay in the API) |
| A-15 | `http/outbound/` (guarded client, target policy) | — | `@kit/outbound-guard` | New kit; SSRF tests (private ranges, redirects, DNS rebinding) carried over | A safe outbound client others can reuse | Same | — | M | ✅ 2026-12-06 |
| A-16 | `infrastructure/lifecycle/` + `infrastructure/context/` | 111 + 409 | `@kit/core` | Move graceful shutdown and request/correlation context; ports for Nest specifics | Reusable lifecycle and context | Same | — | M | ✅ 2026-12-06 (`@kit/core/node`; the product-shaped request context stays in the app) |
| A-17 | Seed-coverage checker + exemption schema | ~500 | `@kit/seed-coverage` | Generic over any Prisma schema; P-07's checks land here | Any Prisma product can audit its seed | Same | P-07 | M | ✅ 2026-12-06 |
| A-18 | Notification delivery engine | part of 12.7k | `@kit/notifications` | Channels, quiet hours, digests, suppression, preferences in the kit; categories and templates stay in the product | Reusable multi-channel notifications | Same | — | XL | ✅ |
| 8-9a | `infrastructure/outbox/` | 1,074 | `@kit/outbox` | Out of `@kit/messaging` + app retention and processors | — | Same | — | L | ✅ 2026-12-06 (relays, settler, retention in the kit; SQL, catalogue, BullMQ processors and the email registry stay in the API) |
| 8-9b | `infrastructure/cache/` | 924 | `@kit/cache` | Tiered cache + cross-instance invalidation (also the authorization kernel cache left from 8-4) | — | Same | — | L | ✅ 2026-12-06 (engine, Redis store + bus, contracts, test store in the kit; the authorization cache is a `defineCache` declaration on it — the declaration stays with its context) |
| 8-9c | `infrastructure/transaction-log/` | 747 | `@kit/transaction-log` | Move + ports | — | Same | — | M | ✅ 2026-12-06 (the day-file engine; format, strategies and worker stay product-side) |
| 8-9d | `infrastructure/logging/` | 381 | `@kit/logging` | Move | — | Same | — | S | ✅ 2026-12-06 |
| 8-9e | `presentation/http/health/` | — | `@kit/health` | Move indicators behind a port | — | Same | — | S | ✅ 2026-12-06 |
| 8-9f | Reporting renderers (PDF / CSV / XLSX, fonts) | part of 5.3k | `@kit/reports` | Streaming engine in the kit; report definitions stay in the product | — | Same | — | L | ✅ 2026-12-06 (model, formatter, registry, CSV / XLSX / PDF renderers, charts, mixed-script text, font registry and test readers in the kit; the dashboard → report builder, the format list, locale, colours and the Noto font table stay in the API) |
| 8-9g | Jobs registry + `infrastructure/jobs/` | 228+ | `@kit/jobs` | Out of `@kit/messaging` + the app registry | — | Same | — | M | ✅ 2026-12-06 |
| 8-9h | Postgres backups | — | `@kit/pg-backup` | Move the backup runner | — | Same | — | M | ✅ 2026-12-06 (the dump tool + connections; runner, storage, drill stay product-side) |
| 8-10 | `integrations-github` client, wire schemas, caches, webhooks | part of 7.9k | `@kit/github` | Move behind ports; scripted-HTTP tests | — | Same | — | L | ✅ |
| 5.1 | API-client engine | part of 3.6k | `@kit/api-client` + auth client | Breaker, token store, refresh single-flight, contract parsing in the kit; product router stays | Any frontend gets the same client | 66 importers unchanged | F-01, F-02 | XL | ✅ 2026-12-06 (kit in `packages/api-client-kit`; router importers unchanged; the 23 files that used moved engine symbols import the kit directly — no re-export shims, recipe 8.C step 9) |
| N-01 | `infrastructure/storage/adapters/` (S3, Firebase, local, CDN, images, scanners) | 820 | `@kit/storage` | First diff against the kit's own S3 adapter; move what is missing; app keeps wiring | One storage kit, no duplicate adapter | Same | — | M | ✅ 2026-12-06 (S3/Firebase/sharp/null were already in the kit; the local driver moved to `@kit/storage/local`; magic bytes, locators, scanner/CDN factories stay — they read the API's file rules) |
| N-02 | `infrastructure/throttling/` | 143 | `@kit/rate-limit/nest` | Move the throttler storage | — | Same | — | S | ✅ 2026-12-06 |
| N-03 | `infrastructure/utils/` (`map-with-concurrency`, `promise-timeout`, `caught-error`, `http-headers`) | 268 | `@kit/core` | Move the product-free ones | — | Same | — | S | ✅ 2026-12-06 |
| N-04 | `presentation/http/` (`validation`, `versioning`, `interceptors`, `openapi`, `middleware`) | 4,666 (19 files mention product/Prisma) | `@kit/http` | Move the generic rest (8-1 moved part) | Thinner app shell | Same | — | L | ✅ 2026-12-06 (earlier rounds had moved validation, versioning, the response / performance interceptors and the zod → OpenAPI converter; this round the OpenAPI artifact serializer and the request-start middleware. What stays is product binding: the version list, the RLS interceptor, the API's request context) |
| N-05 | `infrastructure/idempotency/` (app side) | 827 | `@kit/idempotency` | Move what is generic | — | Same | — | M | ✅ 2026-12-06 (the interceptor + `@IdempotentRoute()` → `./nest` over an `IdempotencyHttpPorts` port; record store, locks binding, retention, scope naming stay in the API) |
| N-06 | `prisma/seed/deterministic-uuid.ts` | 17 | `@kit/faker` (`uuid.uuidFor(namespace, key)`) | Add to the uuid provider with tests; seeds import it | Seeds and tests share one id rule | Same | — | S | ✅ 2026-12-05 |
| F-05 | Emoji search ×2 | 26 blocks | `@workspace/ui-kit-logic` | One implementation used by web and native | — | Duplicates gone | — | S | ✅ 2026-12-06 |
| F-06 | Showcase scripts ×2 | ~110 blocks | `@workspace/tooling` + `ui-kit-logic` | One implementation | — | Duplicates gone | — | M | ✅ |

---

## 4. Documentation, quality and the gate

| Id | Item | How | Improvement it brings | Done when | Depends on | Effort | Status |
|---|---|---|---|---|---|---|---|
| D-01 | Design-doc sweep over the 19 older kits (8-11) | `requireDesignDocConfig` on each kit; write **Design / How to use / Where to use** blocks; then move the rule into the presets | Every kit documents its design | Lint green repo-wide for the scope | — | L | ✅ |
| D-02 | Packages rebuild on change during `dev` (P8) | `dist/` watchers in the `dev` task | Faster local loop | `dev` picks up kit changes | — | S | 🔵 |
| C-01 | Coverage to 100% everywhere | Largest gap first: admin (branches 63%), ui (74%), web, merchant (95%), then the 95–99% packages; thresholds only ratchet up | The programme's standing goal | Every workspace 100 / 100 / 100 / 100 | — | XL | ✅ 2026-12-06: every TS workspace 100 ×4, every floor at 100 (PROGRESS C-01 row) |
| G-01 | Final gate (step 6) | `format` → `showcase:generate` → `lint` → `typecheck` → `test` → `test:e2e` → `ci:local` (`--skip-e2e` then `--e2e-only` if dev servers hold the ports) | Proof the whole repo is green | All green; coverage table; logs; report with own-ups and ELI5 | everything above that is approved | M | ⬜ |

---

## 5. Decisions from the owner (answered 2026-12-05)

| # | Question | Answer | Effect on the plan |
|---|---|---|---|
| Q-1a | API + seed clean-ups A-12, A-13, A-21, S-01 + S-02 | All approved | 🟣 → 🔵 |
| Q-1b | Front-end de-duplication F-04, F-05, F-06, F-07 | All approved | 🟣 → 🔵 |
| Q-1c | Large-file splits F-09, F-10 | Both approved | 🟣 → 🔵 |
| Q-1d | Extractions N-01, N-02 + N-03, N-04 + N-05, N-06 | All approved | 🟣 → 🔵 |
| Q-1e | A-01 generated `routeTree.gen.ts` | Typed generator output (fallback: exclude `*.gen.ts`, reported) | 🟣 → 🔵, How updated |
| Q-1f | A-02 k6 `typeof` / `Array.isArray` | Bundle zod into the k6 script; no lint exception | 🟣 → 🔵, How updated |
| Q-1g | C-01 coverage to 100% | Already approved on 2026-12-03 (my listing error) | 🟣 → 🔵 |
| Q-2 | When to do the line-by-line audit (P-01) | Per area, as each is touched; untouched areas in one sweep before G-01 | P-01 How updated; §6 |
| Q-3 | Locales (P-02, P-03) before or after seeds and simplifications | After | P-02 depends on §1 + §2; §6 |
| Q-4 | Seed volume (P-06) | 10× on every generated table (fixed D10 rows not multiplied) | P-06 How updated |
| Q-5 | Seed time budget (P-06) | ≤ 3× today (≈ 5 m 48 s); over budget → stop and report, never quietly lower volume | P-06 How updated |
| Q-6 | How e2e tests make their own data (P-08, P-09) | API first; seed factories only where no endpoint exists | P-08, P-09 How updated |
| Q-7 | Seed in CI once random is the default (P-10) | Random, printed in the job log | P-10 How updated |

No open questions remain. A new question found while working is added here as Q-8 onwards and asked before acting
on it.

---

## 6. Order and dependencies

P-01 (audit) runs **inside** every step below: each area is read in full just before it is changed (Q-2).

| Order | Items | Why this order |
|---|---|---|
| 1 | P-04, N-06 | Small; the e2e work needs the constants, and the factories use `uuidFor` |
| 2 | P-05, S-01, then P-06, P-07, then S-02 | Seed content and volume, then its quality check; the old helpers go once nothing uses them |
| 3 | P-08, P-09, then P-10, P-11 | Random seeds only once tests no longer read seed values |
| 4 | A-10, A-11, A-12, A-13, A-20, A-21, F-08, F-03, A-01, A-02 | API simplifications and rule-scan fixes with no dependencies |
| 5 | F-01, then F-02, then 5.1 | Router first, then variants, then the client kit |
| 6 | F-04, F-05, F-06, F-07, then F-09, F-10 | Front-end de-duplication first, so the big splits move shared code only once |
| 7 | A-14 … A-18, 8-9a … h, 8-10, N-01 … N-05 | Extractions (N-04 with A-14, both land in `@kit/http`; N-03 with A-16 in `@kit/core`) |
| 8 | D-01, D-02, then P-02, P-03 | Documentation, then the remaining locales (Q-3: after seeds + simplifications) |
| 9 | P-01 final sweep, C-01, then G-01 | Areas nothing touched, coverage, then the single final gate |

**Log when:** after every completed item — a row in `PROGRESS-2026-12-03.md` and the matching cell in
`IMPLEMENTATION-2026-11-24.md` (I-7).
