# Plan — test coverage above 95% everywhere (written 2026-11-19, work starts Saturday 2026-11-21)

Goal: every workspace that has tests, in **all three repos**, is above 95% on **all four** coverage metrics: lines, statements, functions and branches. Every source file counts, including files no test loads today. The tests prove what a user actually does, including the awkward cases (§4), not only the happy path.

| Repo | Workspaces in scope |
|---|---|
| `nestjs-nextjs-turborepo-starter-kit` (this repo) | **apps/web, apps/mobile, apps/admin, apps/merchant**, apps/api, apps/docs, apps/analytics-consumer, apps/server-agent, apps/load-runner, packages/ui, packages/ui-native, packages/ui-kit-logic, packages/client, packages/api-client, packages/shared, packages/messaging, packages/oxlint-config, packages/tokens, packages/tooling, packages/docs-content, packages/docs-renderer, packages/docs-sync, infra/aws. In short: everything that has tests. |
| `nextjs-admin-dashboard-layout` | The whole app: one Vitest workspace, 380 test files today. |
| `expo-boilerplate` | The whole app: one Jest workspace, 346 suites today. |

Second goal (added 2026-11-19 by the owner): **make the tests faster.** Today `format → lint → typecheck → test → test:e2e → ci:local` takes about 15 minutes for the unit tests alone, and every `git push` waits the same 15 minutes in the pre-push hook. More tests (this plan) would make that worse, so part T (§5.1) finds where the time goes and cuts it, first, before the coverage parts add tests.

Status: **not started.** Tonight (2026-11-19) the package upgrades and the full gate ran instead; see §9. Parts are marked ✅ when done, each with a note on what was done, what it achieved, and how each problem was solved.

---

## 1. Decisions already made (the owner, 2026-11-19)

| Question | Decision |
|---|---|
| Which metrics | All four above 95%: lines, statements, functions **and branches**. |
| Which files count | Every source file. Untested files show up at 0% and then get tests. |
| Which repos | This repo, `nextjs-admin-dashboard-layout` and `expo-boilerplate`, with the same rules everywhere. |
| What the tests prove | What the user uses (form validation, button clicks, navigation, keyboard, and so on) **and** the edge cases (§4). When the code does not handle an edge case, the **code is fixed first**, then the test proves it. |
| Thresholds | Each config's `thresholds` is raised to just below the reached values, and never lowered. |
| Budget | The owner's quota is limited. Work one part per session, stop at a part boundary, and record where it stopped (§8). |
| Test speed | Part of this plan (added 2026-11-19): find out why the unit tests, the e2e tests and the pre-push hook each take ~15 minutes, and make them faster without weakening a single check (§5.1). |
| Go (owner, 2026-11-22) | The Go migration (`docs/architecture/go-migration-plan.md`) will delete apps/api and port the TypeScript workers. They stay **in scope** anyway: "we'll deal with the migration later". |
| Order (owner, 2026-11-22) | **Go: part T (speed) first, then the coverage parts.** |

## 2. Baseline (measured 2026-11-19, this repo, before any work)

These configs count **only files some test loads**, so the real figures are lower. Part A re-measures with every file counted. The two sibling repos have not been measured yet; part A measures them.

| Workspace | Lines | Statements | Functions | Branches | Uncovered lines to reach 95% |
|---|---|---|---|---|---|
| apps/api (unit only) | 75.6% | 75.3% | 67.9% | 65.7% | ~6,850 |
| apps/admin | 81.0% | 82.3% | 81.7% | 56.1% | ~3,440 |
| packages/ui | 83.2% | 83.2% | 82.4% | 71.1% | ~2,570 |
| packages/client | 83.3% | 83.3% | 84.0% | 75.1% | ~455 |
| apps/merchant | 84.0% | 83.9% | 79.0% | 71.7% | ~420 |
| packages/oxlint-config | 72.3% | 71.7% | 72.0% | 50.3% | ~115 |
| apps/web | 89.8% | 89.9% | 87.4% | 81.6% | ~70 |
| apps/analytics-consumer | 81.2% | 81.0% | 81.6% | 57.1% | ~20 |
| apps/server-agent | 82.9% | 82.6% | 76.4% | 53.7% | ~15 |
| infra/aws (after tonight's tests) | 90.9% | 88.9% | 84.2% | 74.3% | ~4 |
| packages/messaging | 92.6% | 92.5% | 86.4% | 84.2% | ~17 |
| packages/api-client | 94.3% | 93.2% | 95.7% | 83.1% | ~5 |
| packages/ui-kit-logic | 94.7% | 94.7% | 91.1% | 88.4% | ~7 |
| packages/shared | 95.2% | 94.8% | 86.1% | 84.2% | branches, functions |
| apps/mobile (Jest) | 96.2% | 96.1% | 94.8% | 83.2% | branches |
| packages/ui-native (Jest) | 98.0% | 97.9% | 97.3% | 91.5% | branches |
| packages/docs-renderer | 96.8% | 96.7% | 98.6% | 87.0% | branches |
| packages/docs-sync | 96.6% | 96.7% | 96.2% | 88.7% | branches |
| packages/tokens | 99.6% | 99.6% | 100% | 85.0% | branches |
| packages/tooling | 98.3% | 98.3% | 98.4% | 91.8% | branches |
| packages/docs-content | 100% | 100% | 100% | 97.1% | — |
| apps/load-runner | 98.2% | 98.3% | 100% | 96.9% | — |
| apps/docs | not measured yet (its 3 failing tests were fixed on 2026-11-19, see §7; part A measures it) | | | | |

## 3. Rules for the work

| Rule | Meaning |
|---|---|
| User behaviour first | Test what a person does: type into a field, submit, click, open and close, navigate, use the keyboard, pull to refresh, go back. For the API: each endpoint's success, validation failure, unauthenticated, forbidden, not found, conflict and rate limit. Use Testing Library queries by role and label (web and mobile) and `userEvent` (web), never implementation details. |
| Edge cases are code first, test second | For each case in §4, check that the code handles it. If it does not, fix the code at the owning layer (for example disable the button while the request is in flight, or make the command idempotent), then write the test. Log the fix in §6. |
| Real assertions | Every test asserts an outcome the user or caller can observe. No test that only executes a line, no snapshot padding, no `expect(true)`. |
| No exclusions to reach the number | No `/* v8 ignore */` or `istanbul ignore`, and no file excluded to lift a percentage. The only excludes are files with nothing to execute or that are not source: generated artefacts, type-only declarations, test helpers and fakes, config files. Each is listed in the config with its reason. |
| Tests live in `__tests__/` | Beside the code, in every app and package, in all three repos. |
| Same code, same tests | Where the code is mirrored (this repo's `packages/ui` and `apps/admin` ↔ `nextjs-admin-dashboard-layout`; `apps/mobile` and `packages/ui-native` ↔ `expo-boilerplate`), the tests are mirrored too, with the same names and layout. |
| Scoped checks while working, full gate at the end | Per workspace: format, lint, typecheck and that workspace's tests. The full gate (`format → lint → typecheck → test → test:e2e → ci:local`) runs once, after the last part. |
| No subagents, no workarounds | As the standing instructions say: root-cause fixes only. |

## 4. Edge cases every test pass must cover

The code must handle each case, and the tests prove it.

| Area | Edge cases |
|---|---|
| Buttons and actions | Double click or double tap submits **once**: disabled while pending, or an idempotency key. A click while disabled does nothing. Keyboard Enter and Space activate it. A slow response shows a pending state. Leaving the page mid-request causes no state update after unmount. |
| Forms | Each field's validation message appears and blocks the submit. Fields that are empty, whitespace only, too long or invalid (email, phone, date ranges where the end is before the start). Server-side validation errors are mapped onto the right field. Submitting twice. The reset and cancel paths. Unsaved-changes guards. Values are kept after a failed submit. |
| Data loading | Loading, empty, error and retry states. A 401 sends the user to sign-in. A 403 shows a "no access" state. A 404 shows a not-found state. Network offline (mobile: offline banner and queued retries). A stale response arriving after a newer one must not overwrite it. |
| Lists and tables | No rows, one row, many rows and pagination edges (first and last page, page out of range). Sorting and filtering produce an empty result. Selection survives paging, or is cleared deliberately. Bulk actions with nothing selected. |
| Dialogs and menus | Opening and closing with Escape, an outside click and the close button. Focus is trapped while open and returns to the trigger when closed. Confirm dialogs: cancel does nothing, confirm runs once. |
| URL state | Invalid query parameters fall back to defaults. Back and forward restore the state. A deep link to a missing record. |
| Auth and permissions | A signed-out user, an expired session (refresh succeeds, then fails), a missing permission (button hidden or disabled, and the API refuses), impersonation, MFA steps. |
| API commands | Validation failure. Forbidden (per role and per tenant). Not found. A soft-deleted record. Concurrent writes (version or CAS conflict). Idempotent replay. Audit record written. Rate limit. |
| API queries and services | The actor guard rejects (as a rejected promise). The tenant scope. An empty page. The cursor at the end. |
| Mobile specifics | Reduce Motion on (no entering animation strands a view). Android back. Keyboard covering inputs. Pull to refresh while already refreshing. Push notification taps from a cold start. |
| Jobs and messaging | A retry after a failure, a poison message, a duplicate delivery (idempotent consumer), and shutdown mid-job (ADR 095: the job finishes first). |

## 5. Parts, in order

Each part is one or more sessions, and each ends with its scoped checks green and the thresholds ratcheted.

| Part | Scope | How | Status |
|---|---|---|---|
| T | **Test speed, all three repos** (first, before A: every later part runs the tests many times, and the new tests would only add to the wait). | Measure where the 15 minutes go, then cut them without weakening a check. Full detail in §5.1. | 🟡 T1, T4, T5, T6 done (mobile 546 s → 45 s, api 77 s → ~25 s); T2, T3, T7 wait on the owner; T8–T10 open |
| — | **Progress log, 2026-11-22 (evening).** | The owner asked for every number above 95%, most time on api, admin and ui. Measured: api unit-only with every file counted 61.6% lines / 57.0% branches; unit + e2e merged (blob reports, `vitest --merge-reports`) 84.5% / 72.9%. Added: api `notification-fan-out.spec.ts` (fan-out 96% / 94% branches), `notification-type.spec.ts`, `geo-write-input.mappers.spec.ts` (0% → 99% branches); ui `accordion.test.tsx` (no test before), `support.test.ts` (canvas probe made testable through `EmojiProbeContext`), `shortcut.test.ts`; admin showcase sweep (every example used control by control, 6 shards, 19 s): admin 81.9% → 86.3% lines, 57.8% → 63.9% branches. All mirrored to `nextjs-admin-dashboard-layout`. Bugs found: §6. Next: part A config (count every file, exclude test fakes, API merged figure in `ci:local`), then api application services, ui's largest components (gantt, spreadsheet, time picker), admin's kanban and releases pages. | 🟡 |
| — | **Owner, 2026-11-22 night: "complete the coverage for every workspace, leave nothing behind; fix any bug a test finds at once; recount; then check the Load and Mobile nightlies."** Per-workspace status (every source file counted, test support excluded): server-agent ✅ 99.4% lines / 96.1% branches (machine readings injectable, `run.ts` loop; bug fixed: an unreadable /proc/stat failed the whole report). analytics-consumer 🟡 90.0% / 62.5% unit-only (lifecycle moved to `worker.ts` and tested; CLI and main wiring tested; its db-login SQL is e2e-proven, so its honest figure is unit + e2e merged, 96.8% / 89.5% on the files they load). infra/aws ✅ 97.7% / 95.6% (`bin/app.ts` counted and tested; bug fixed: a blank `CDK_DEFAULT_REGION` / `CDK_DEFAULT_ACCOUNT` crashed synthesis with "aws:///"). messaging 🟡 96.7% / 88.1% (Nest infrastructure modules tested; `BullMqHealthIndicator` takes only the queue part it reads; the rest is the Postgres inbox store, e2e-proven, and error fallbacks). api-client ✅ 98.6% / 94.8% (callers, breaker and router edges tested; fixed: `createCaller` refused the application's own `apiRouter` at the type level; two dead branches removed: a `FormData` body the `DataValue` type cannot carry, and an unreachable "mapper bound nothing" check). oxlint-config ⚠️ 71.7% / 50.3% as measured: its plugin rules (`plugin/*.js`) are tested through the real `oxlint` binary in a subprocess (`lintAsIf`), which in-process v8 coverage cannot see; an in-process harness needs an ESTree parser this package does not have (a new dependency, owner's call). Remaining branch gaps everywhere include the `error instanceof Error ? … : String(error)` fallback (32 files): reaching it needs a non-Error rejection, which lint bans, and a shared helper cannot type its parameter (`unknown`, `{}`, a one-use generic and tag sniffing are all banned), so it stays inline and uncovered by design. Load nightly ✅ green on `de130199` (run 45032438794); Mobile nightly ✅ green on `de130199` (run 45032442302). web 🟡 in progress: every file counted it measured 76.1% / 75.8%; `claim-flow.tsx` 0 → 100% / 98% (17 tests). | 🟡 |
| A | **Measurement, all three repos.** | (1) `coverage.include` in every Vitest config (`src/**/*.{ts,tsx}`, plus `app/`, `components/`, `lib/`, `contexts/`, `features/` and similar for the Next apps), and `collectCoverageFrom` in every Jest config. (2) Add the `json-summary` and `json` reporters next to `text-summary`, written to `coverage/` (git-ignored), and list the files under 95% per workspace. (3) API: unit and e2e coverage measured together. Both suites run with `--coverage` and the blob reporter, then `vitest --merge-reports --coverage` produces the one figure the thresholds check. Prisma repositories, RLS and the HTTP pipeline are proven against real Postgres in e2e, where `rules/11` puts them; mocking the database to cover SQL would prove nothing. (4) Record the new baseline in §2 for all three repos. | ⬜ |
| B | Small workspaces in this repo: oxlint-config, messaging, api-client, shared, ui-kit-logic, tokens, tooling, docs-content, docs-renderer, docs-sync, load-runner, analytics-consumer, server-agent, infra/aws. | Mostly branches: the error paths and invalid inputs each module already handles. | ⬜ |
| C | **apps/web** and **apps/merchant** (this repo), and packages/client. | User flows per page: sign-in and sign-up forms, the merchant console's forms and tables, the double-submit and permission cases from §4. | ⬜ |
| D | **packages/ui** (web UI kit), mirrored to `nextjs-admin-dashboard-layout`'s copy. | Every interactive component: keyboard, focus, disabled, controlled and uncontrolled, empty data. The kit stays data-agnostic, so its tests drive props and events. | ⬜ |
| E | **apps/admin**, then the rest of `nextjs-admin-dashboard-layout`. | Each page: the list, view and edit flows, forms, bulk actions, settings, the audit log; the §4 cases. | ⬜ |
| F | **apps/api**, context by context: platform first, then identity, authorization, tenancy, rewards, claims, notifications, reporting, integrations-github, kanban, webhooks, files, feature-flags, operations, tiers, referrals, saved-views and reference-data. | Unit: handlers, application services, domain policies and value objects. E2E: the persistence adapters and endpoints that a unit test cannot prove. | ⬜ |
| G | **apps/mobile** and packages/ui-native, mirrored to `expo-boilerplate`. | Mostly branches: screens' error, empty and offline states, and the mobile cases in §4. | ⬜ |
| H | apps/docs. | Its 3 failing tests were fixed on 2026-11-19 (§7), so it can be measured in part A and covered here. | ⬜ |
| I | Ratchet every threshold to the reached values (all three repos); add the 95% floor on all four metrics to `rules/11` (and the sibling repos' rules); update `enhancements.md` 3.1 and the progress log; full gate in all three repos. | | ⬜ |

### 5.1 Part T — test speed (plan only; not implemented)

**Why:** each run of the gate costs the owner about 15 minutes of unit tests, and every `git push` repeats them in the pre-push hook. On 2026-11-19 the pre-push run took 15 min 21 s for 2,137 test files and 21,280 tests, and the full `ci:local` took 31 minutes. Coverage work runs the tests over and over, and more tests make every run longer. So this comes first.

**Rule for this part:** faster only by doing less **wasted** work, never by checking less. No skipped or deleted tests, no lower thresholds, no shorter timeouts that make tests flaky, no "only run tests on CI". Every idea below is a **hypothesis**: it is measured before and after, and kept only if it saves real time with the same results.

**What is known today (facts from the repo, 2026-11-19):**

| Fact | Where | Why it matters |
|---|---|---|
| The root `pnpm test` is `turbo run test --concurrency=1`: one workspace at a time, 24 workspaces in a row. | `package.json`, `packages/tooling/src/ci-local/ci-local-plan.ts:132` | The total is the **sum** of every workspace. The reason is in `docs/technical/operations/ci.md`: on a **4-vCPU CI runner**, 17 suites at once made screen tests 5× slower and tipped them past their timeouts. That reason is about the CI runner. Locally, a Mac with more cores may be able to run 2–3 suites side by side safely. That is not measured yet. |
| `test` is **not cached** in Turborepo: the unit tests always run in full, even for a workspace that did not change since its last green run. | `turbo.json`, the pre-push hook's header comment | A push that only touched `apps/docs` still runs the API's, mobile's and admin's suites (most of the 15 minutes). Lint and typecheck are already cached and take 2–3 s on a push. |
| Each unit-test run measures coverage (`--coverage`). | each workspace's `test` script | v8 coverage adds time, and part A will widen it (every file counted, API unit + e2e merged). |
| CI already splits the unit tests into 6 shards on 6 runners; the longest shard sets the time. | `docs/technical/operations/ci.md` (Unit tests row) | Locally there is no such split: one machine runs all of it in a row. |
| The API unit suite includes specs that use a **real Postgres** (`e2e/support/**/*.spec.ts`, for example `sql-statement-counter.spec.ts`, which creates a scratch database per test). | `apps/api/vitest.config.unit.ts:29` | Creating and dropping databases is slow, and these tests skip silently when `DATABASE_URL` is unset, so they behave differently on different machines. |
| Vitest prints, per suite, how the time splits (for example apps/docs: "import 52%, transform 22%, tests 13%, environment 12%") and suggests `isolate: false` ("~659 ms faster"). | the test output | In many suites most of the time is **importing and transforming code**, not running tests. That is where to look first. |
| The API e2e suite starts per-worker databases (`globalSetup`, `E2E_MAX_WORKERS`). | `apps/api/vitest.config.e2e.ts` | Database setup per worker, and booting a Nest app per spec file, may dominate the e2e time. |
| expo-boilerplate's `trace-examples-use.test.tsx` takes 81 s for 22 tests. | §7 | One file that slow holds up a whole Jest worker. |

**Steps:**

| Step | What | How | Output |
|---|---|---|---|
| T1 | **Measure, don't guess.** | For every workspace in all three repos: the wall time of its `test` script, and the 30 slowest test files (Vitest `--reporter=json`, Jest `--json`, which give each file's duration). Split each suite's time into import, transform, setup, environment and tests (Vitest prints this). Time each `ci:local` step and the e2e suites the same way. Note the machine (cores, memory) next to the numbers. | A table in this section: workspace → seconds → top slow files → where the time goes. The whole of part T is decided from this table. |
| T2 | **Pre-push runs only what the push can break.** | Option 1: cache `test` in Turborepo with correct `inputs` (a workspace's own source and tests, the workspaces it depends on, its configs, the lockfile and the env vars it reads), so an unchanged workspace replays its last green result. Option 2: the pre-push hook runs `--affected` (workspaces changed since `origin/main`, plus everything that depends on them), and CI still runs everything. Both need a reason the result can be trusted, so first list every test whose result depends on something outside its inputs: a real database, the network, the clock, env vars. Those must be declared as inputs or must not be cached. | A decision for the owner (below), then the change in `turbo.json` and `packages/tooling/src/pre-push/`, with a test for the hook's choice. |
| T3 | **Run workspaces side by side locally, if it is safe.** | Measure `--concurrency=2` and `3` on the owner's machine, with each suite's `maxWorkers` capped so the total stays at the core count (the 2026-10 slowdown came from 17 suites each taking every core). Keep `--concurrency=1` on the 4-vCPU CI runners. If it helps, make the number come from the machine's core count, written in one place (ci-local and pre-push share it). | Before and after timings, and no test newly slow or flaky in 5 runs. |
| T4 | **Cut import and transform time in the slow suites.** | Per suite, from T1: try `isolate: false` where tests share no module state (check each suite for globals, module-level singletons and `vi.mock` that leak between files); `pool: "threads"` vs `"forks"`; Vitest's dependency optimizer for heavy UI packages; trimming setup files that every file imports but few need. Jest (mobile, expo-boilerplate): the transform cache, `maxWorkers`, and `transformIgnorePatterns` so large `node_modules` packages are not re-transformed. | Each change kept only with numbers. A suite that needs isolation keeps it. |
| T5 | **The API's slowest specs.** | The real-database specs in the unit suite: share one scratch database per file (create in `beforeAll`, clean between tests) instead of one per test, or move them to the e2e suite, where the database belongs (`rules/11`). E2E: clone databases from a migrated template (`CREATE DATABASE … TEMPLATE`) instead of migrating each, and boot the Nest app once per worker instead of once per spec file, if the specs allow it. | API unit and e2e timings before and after. |
| T6 | **The slow single tests.** | Each test file over ~10 s from T1 (expo-boilerplate's 81 s `trace-examples-use` first, and the same test in this repo's mobile app): find out why. Usually it renders far more than it needs, waits on real timers, or waits for a timeout to pass. Use fake timers, render only what the test checks, and split a file with too many unrelated tests. Never raise a timeout to make it pass. | The file's time before and after. Same assertions. |
| T7 | **Coverage without the wait.** | Part A makes coverage wider (every file counted, API unit + e2e merged). Measure what `--coverage` costs per suite. Decide (owner) whether the pre-push hook needs coverage at all, or whether coverage thresholds are enforced by `pnpm test`, `ci:local` and CI only. The thresholds stay enforced in all of those. | A decision, then the hook and the scripts changed to match. |
| T8 | **`ci:local` (31 min).** | Time each step (T1). See which steps could run at the same time without competing for the CPU (for example lint and typecheck are cached already; the build is limited to 3 at a time for memory). The browser suites need the owner's dev servers stopped (ports 8080, 3000, 3001). | Step timings before and after. |
| T9 | **The same in the sibling repos.** | `nextjs-admin-dashboard-layout` (Vitest, 5,131 tests) and `expo-boilerplate` (Jest, 346 suites): T1, T4 and T6, with the same configs as this repo where the code is mirrored. | Their timings in the T1 table. |
| T10 | **Keep it fast.** | Write the budget into `rules/11` and `docs/technical/operations/ci.md`: for example "a unit test file over N seconds needs a reason". Optionally add a check that lists the slowest files after each run, so a new slow test is noticed when it lands. | Rule and docs updated. |

**T1 results (2026-11-22, this repo, Mac with 10 cores and 64 GB; `turbo run test --concurrency=1 --summarize`):** 924 s in total.

| Workspace | Seconds | Where the time goes |
|---|---|---|
| mobile (Jest) | **546** | 250 s of tests in **one process**, then ~285 s waiting for a leaked timer. Run directly, the same suite takes 92 s with 9 workers. |
| api | 77 | 46% setup (the real-Postgres specs). |
| admin | 61 | 55% import. |
| ui-native (Jest) | 52 | One process, as for mobile. |
| ui | 51 | 63% import, 20% environment. |
| merchant | 34 | 75% import. |
| client | 24 | 63% import. |
| web | 18 | 58% import. |
| oxlint-config | 17 | 97% tests. |
| tooling | 14 | 75% tests. |
| the other 13 workspaces | about 30 together | — |

**✅ T4, first fix (2026-11-22): jest-expo's one-worker cap.** jest-expo 58's preset (`jest-expo/config/maxWorkers.js`) sets `maxWorkers: 1` whenever `TURBO_HASH` is set. It assumes Turborepo runs several workspaces' tests at once, but `pnpm test` runs them one at a time. So mobile and ui-native ran every test file in one process. In one process, a leaked timer also kept Jest alive for minutes after the last test. With workers, Jest force-closes that worker instead ("A worker process has failed to exit gracefully"). Fix: both Jest configs set `maxWorkers` to Jest's own default (every core but one). Test: `packages/tooling/src/mobile-jest/__tests__/jest-workers.test.ts`. Result through Turborepo: mobile 546 s → 88 s, ui-native 52 s → 12 s, with the same 1,994 and 1,409 tests and the same coverage. expo-boilerplate is not run through Turborepo, so it never had the cap.

**✅ T6 and T4/T5, second round (2026-11-22, same machine).**

| Workspace | Before | After | What was wrong | Fix | Guard |
|---|---|---|---|---|---|
| mobile (Jest) | 95 s (546 s through Turborepo before round one) | **45 s**, no worker force-exited | (1) `use-preference-saves.test.tsx` built a bare `QueryClient`; its 5-minute cache timer kept a Jest worker alive ("A worker process has failed to exit gracefully"). (2) react-native-worklets' Jest mock runs each animation frame as `setTimeout(…, 0)`, so a looping spinner asked for a frame every **1 ms** of fake clock and `runOut` rendered 12,000 times per play-out instead of 750. (3) Jest fakes `queueMicrotask`, and React's `act` queues one after every update, so `getTimerCount()` never reached 0 and a play-out always ran its whole budget. (4) The showcase sweep (85 s) and the trace play-out (46 s) were single files, and Jest runs a file in one worker. | (1) `createTestQueryClient()`. (2) `advanceOneStep` moves at least one 16 ms display frame. (3) `fakePlayOutClock()` leaves microtasks real for the play-out only: suite-wide, 217 screen tests rely on faked microtasks. (4) The sweep runs in 4 shard files and the play-out in 2 (`test/shards.ts`, `test/showcase-sweep.tsx`, `test/trace-play-out.tsx`). The same in expo-boilerplate: 354 suites, 40 s. | `test/__tests__/showcase-example.test.ts`, `test/__tests__/shards.test.ts`; `packages/tooling/src/mobile-jest/__tests__/mobile-test-files.test.ts` (one file per shard, every test query client tracked; in Node, because the app's tsconfig has no Node types) |
| api (unit) | 77 s | **22–29 s**, same 633 files, same coverage | (1) The setup file, run before each of the 633 spec files, imported the whole config schema and `@workspace/shared` to copy env strings: 43% of the time. (2) Every file re-imported the same ~3,000 modules (isolation): 63% once (1) was gone. (3) `sql-statement-counter.spec.ts` migrated a scratch database per test, three times (17 s), for tests that only run `SELECT`s. | (1) The values moved to `e2e/support/test-api-env-values.ts`, which imports nothing heavy. (2) Two Vitest projects: specs that mock modules, stub env or globals, fake the clock or write to a global object or a built-in prototype (directly or through a local module they import) stay isolated (80); the rest share modules per worker (553). The rule lives in `packages/tooling/src/vitest-isolation` and reads the source when the config loads. (3) One scratch database per file. | `packages/tooling/src/vitest-isolation/__tests__/vitest-isolation.test.ts`; four shuffled file orders all green |
| ui, admin (jsdom) | 48 s, 56 s | unchanged | Same import cost, but half their files mock modules (`@workspace/client/lib/contexts/identity` in 50 admin files, `next/navigation` in 27). | **Not applied.** Sharing saved only about 6 s each, and a shared jsdom document let one file's leftover DOM fail the next (`display-contract.test.tsx` in a shuffled run). The real fix is fewer module mocks (components taking those dependencies as props or context), which belongs with the coverage parts C–E. | — |

Also fixed on the way: the Vite "import without a file extension" warning in `apps/api/vitest.config.e2e.ts` (§7), with `allowImportingTsExtensions` in the API's tsconfig.

**Still open from part T:** `lint-boundaries.spec.ts` (15 s, one `oxlint` run per case; `lintAsIf` can lint a batch) and `packages/oxlint-config`'s canaries (17 s) the same way. T2, T3 and T7 still wait on the owner's decisions below. T10 (the written budget).

**Decisions the owner makes before T2, T3 and T7 are built:**

| Question | Options |
|---|---|
| The target | For example: `git push` under 3 minutes for a typical change, `pnpm test` under 8 minutes for everything. Set after T1, from real numbers. |
| What the pre-push hook runs | (a) Everything, as today. (b) Only the workspaces the push changed, plus those that depend on them; CI still runs everything. (c) Cached results for unchanged workspaces (T2 option 1). |
| Coverage in the pre-push hook | Keep it, or leave coverage to `pnpm test`, `ci:local` and CI. |
| Local concurrency | Keep one workspace at a time, or allow 2–3 locally if T3 proves it safe. |

## 6. Bugs found by the new tests

| Where | Wrong behaviour | Root cause | Fix |
|---|---|---|---|
| apps/api notifications | A notification whose push cannot be delivered (no device on that app) never reached the person by its declared fallback channel: "Reward approved" / "Reward auto-published" to a merchant with no phone app sent nothing, and recorded no delivery at all. | `defineNotificationType` rendered only the type's own channels, and a fallback channel is by definition not one of them, so `renderEmail` returned null and the fan-out skipped the email silently. | The type renders its own channels and its fallback targets (`notification-type.ts`). Tests: `notification-type.spec.ts`, `notification-fan-out.spec.ts` (2026-11-22). |
| admin showcase (and the dashboard repo's) | Three examples nested a `<button>` inside a `<button>` (avatar "Group Add Button", collapsible "Nested List", tree "Permissions"): invalid HTML that browsers re-parent, screen readers misread, and React reports as a hydration error. The avatar's icon-only button also had no accessible name. | A trigger that renders its own button wrapped a `Button`, and a tree row (a button) held a checkbox. | The tooltip trigger renders as the button (`render`), with `aria-label`; the collapsible's Add button sits beside its trigger; the tree row renders as a `div`. Found by the new showcase sweep, which fails on any React error (2026-11-22). |

## 7. Known issues to clear before or during the work

| Issue | Where | What to do |
|---|---|---|
| `client.query()` called while the client is already executing a query (a pg deprecation; it becomes an error in pg@9) | apps/api: some code runs `Promise.all` over queries on **one** interactive-transaction client. 39 infrastructure files combine `Promise.all` with a transaction; the exact sites are not known yet. | Run the API e2e suite with `NODE_OPTIONS=--throw-deprecation`. Each site then fails its test. Make the queries inside one transaction sequential (one connection cannot run them in parallel anyway), and add a rule to `rules/08` or `rules/19`. |
| ✅ `apps/docs` failed 3 tests | `docs/architecture/data-table-unification-plan.md` had no front matter, and it and ADR 096 had no cover image. | Fixed on 2026-11-19: front matter added, and both covers drawn with `pnpm docs:covers`. Pushed. |
| ✅ An unhandled "Cannot use a pool after calling end on the pool" failed the pre-push run | apps/api `e2e/support/__tests__/sql-statement-counter.spec.ts` | Fixed on 2026-11-19 (commit `9502f18b`): the test started a background query every millisecond and never waited for them, so the ones still queued failed when `afterEach` closed the pool. It now waits for all of them. Whether it failed depended on machine load. Part T6 looks for the same pattern elsewhere. |
| ✅ `trace-examples-use.test.tsx` takes 81 s alone | expo-boilerplate, `src/features/showcase/__tests__/` | Fixed on 2026-11-22 in both repos (§5.1, T6): the play-out rendered once per millisecond of a looping animation's mock frames. It now steps a display frame at a time and runs in two shard files; no timeout was raised. |
| ✅ A Vite warning: `import "./e2e/support/e2e-worker-databases"` without a file extension | apps/api `vitest.config.e2e.ts` | Fixed on 2026-11-22: the `.ts` extension, with `allowImportingTsExtensions` in the API's tsconfig. |

## 8. Resume checklist (Friday or Saturday)

1. `source ~/.nvm/nvm.sh && nvm use` in each repo (this repo: Node 26.13.1; the siblings also run on 26.13.1).
2. `git status` in all three repos. This repo's changes were committed and pushed on 2026-11-19 (`9502f18b`). The two sibling repos' upgrades are still uncommitted (§9); keep them.
3. Start part T (§5.1, step T1: measure), then part A. Get the owner's answers to the §5.1 decisions before building T2, T3 and T7. After each part: update §2 (new figures), §5 (✅ plus a note), §6 (bugs) and the thresholds.
4. Stop at a part boundary when the session budget runs low, and write in §5 exactly where the work stopped.

---

## 9. Done tonight (2026-11-19): package upgrades and the gate

### 9.1 This repo

| What | Implementation | Why |
|---|---|---|
| Upgraded every package to its newest release that is at least a day old | `npm-check-updates --workspaces --root --cooldown 1 -u` across all 25 workspaces, then `rm -rf node_modules pnpm-lock.yaml` and `pnpm i` (the owner's request), then `pnpm db:generate` (schema blocks plus `prisma generate`) | The owner asked for a full sweep, a fresh lockfile, and the Prisma client regenerated so the API runs. `--cooldown 1` matches pnpm's 24 h `minimumReleaseAge` supply-chain rule, so nothing too new is pulled in. |
| Notable moves | pnpm 12.16.1 → 12.21.0, Nest 12.4 → 12.5, tsrs 0.24 → 7.1.0-beta.tsrs2, oxlint 1.93 → 1.94, oxfmt 0.78 → 0.79, recharts 3.10 → 3.11, tiptap 3.33 → 3.34, Expo 58.0.24 → 58.0.26 (and its modules), aws-cdk-lib 2.276 → 2.277, @platformatic/kafka 2.16 → 2.17, plus patches | Newest stable releases. tsrs3 and turbo 2.11.13 are under a day old and come in the next sweep. |
| Held back, each with its blocker (recorded in `pnpm-workspace.yaml` → "Versions held back") | react/react-dom 19.3.1, react-native-reanimated 4.7.2, svg 15.16.1, keyboard-controller 1.23.1, view-shot 6.2.1, worklets 0.13.1, metro 0.88, `@babel/plugin-transform-dynamic-import` 8 | Expo 58.0.26's `bundledNativeModules.json` pins the old versions (React Native needs an exact React match), `@expo/metro` bundles metro 0.87.1, and babel-preset-expo runs on Babel 7. Both `expo install --check` (offline) and `pnpm check:expo-latest` (online) pass. |
| Held: fontkit 3 | Stays on 2.0.4 | PDFKit 0.20.2 (latest) draws with fontkit ^2.0.4, and the API's report-font registry validates the fonts with fontkit before PDFKit draws them. The validator and the renderer must be the same engine. |
| Held: eslint 10 | Stays 9.39.5 | It is only the peer of the oxlint JS plugins (eslint-plugin-react 7.37, jsx-a11y 6.10), whose peer ranges stop at ^9. |
| Fix: infra/aws typecheck (aws-cdk-lib 2.277) | `OriginBucket` overrides the new `encryption` getter, through `knownBucketEncryption()`: it returns the known mode, and if the mode is not known it **stops synthesis**. 3 new tests: the known mode, the unknown mode, and the synthesized bucket's SSE-S3 config. Floors raised to 90/88/84/74. | CDK 2.277 added `Bucket#encryption: BucketEncryption \| undefined` against `IBucket#encryption?: BucketEncryption`, the same mismatch the class already handled for `isWebsite`. "Unknown" must never be replaced by a guessed default, because a consumer decides key grants from it. |
| Fix: admin typecheck (recharts 3.11) | `chart-22.tsx` passes `fill` to `<Sector>` only when the slice has one; showcase sources regenerated. | recharts 3.11 types `Sector`'s `fill` as `string \| RechartsFill`, no longer accepting `undefined`. An absent fill now keeps Sector's default instead of an explicit `undefined`. |
| Fix: the EAS guard test | `apps/mobile/eas.json` pnpm 12.16.1 → 12.21.0 | The guard requires EAS builds to use the repo's own pnpm. It caught the bump. |
| Fix: the dependency-override guard test | Removed the `gaxios>uuid` override and its guard test | With the fresh lockfile, the installed gaxios (7.3.1, 8.3.3) no longer depends on uuid, and uuid is not installed at all. The security override was dead, so its guard had nothing left to check. |
| Fix: `FeatureFlagGate` (mobile, both repos) | Returns `ReactNode` directly instead of wrapping it in a one-child fragment | oxlint 1.94 flags the useless fragment in expo-boilerplate (whose config enables the rule). The fragment existed only to turn a `ReactNode` into a `JSX.Element`, and React 19 components may return `ReactNode`. Changed in both repos so the code stays identical. |
| pnpm "agent skills" prompt | `permissions: skills: false` for `@tanstack/react-router` and `@tanstack/react-start`, next to the existing `@tanstack/react-table` | pnpm 12.21 asks whether a dependency may add agent skills. The repo's own rules are the agent's instructions, the same decision already made for react-table. |
| Gate results | format ✅, lint ✅, typecheck ✅, test ✅ (every workspace except apps/docs: §7), test:e2e ✅ (API 122 files / 783 tests, analytics-consumer 4 / 16), ci:local ✅ except the apps/docs steps (§9.4) | |
| Also done earlier today | D1 (ADR 096): 64 of the 119 query handlers became application-service methods, and 55 stay as queries. A wiring bug found by e2e (the authorization services were not exported to `AuthorizationHttpModule`) was fixed. See `PROGRESS-2026-11-19.md`. | |
| Nothing committed | All three repos have uncommitted changes, as the standing instructions require | Review, then commit. |

### 9.2 `nextjs-admin-dashboard-layout`

| What | Implementation | Why |
|---|---|---|
| Upgraded | `npm-check-updates --cooldown 1 -u` and `pnpm install` (lockfile kept): pnpm 12.21.0, recharts 3.11, oxlint 1.94, oxfmt 0.79, tsrs 7.1.0-beta.tsrs2, intl-messageformat 12.2, react-query 5.108, react-resizable-panels 4.24, lucide-react 1.74, playwright 1.65.1, postcss, axe-core | The same sweep as this repo. |
| Fix | The same `chart-22.tsx` change as this repo, and showcase sources regenerated | recharts 3.11 (as above), with the same code in both repos. |
| Checks | lint ✅, typecheck ✅, test ✅ (380 files, 5,131 tests) | |

### 9.3 `expo-boilerplate`

| What | Implementation | Why |
|---|---|---|
| Upgraded | `npm-check-updates --cooldown 1 -u` and `pnpm install`: Expo 58.0.23 → 58.0.26 and every expo-* module, expo-router 58.0.32, expo-web-browser 58.1, react-query 5.108, zustand 5.1, uniwind 1.14, nuqs, marked, tailwindcss, lottie 7.5.1, oxlint 1.94, oxfmt 0.79, tsrs 7.1.0-beta.tsrs2 | The same sweep. |
| Held | react 19.3.1, reanimated, svg, keyboard-controller, worklets, **gesture-handler 3.5** (Expo pins ~3.3.0), `@babel/core` 8 and the Babel 8 plugin | Expo 58.0.26's pins and its Babel 7 toolchain. `expo install --check` passes. |
| Fix | `FeatureFlagGate` (see 9.1) | oxlint 1.94's `jsx-no-useless-fragment`. |
| Checks | lint ✅, typecheck ✅, test: 345 / 346 suites ✅; `trace-examples-use` timed out under load (passes alone, 22/22, but takes 81 s: §7) | |

### 9.4 ci:local (this repo, 31 min)

| Step | Result | Note |
|---|---|---|
| Lint, typecheck, RLS manifest drift, security SQL, dependency consistency, migration history, dependency audit, secret scan, docs links | ✅ | |
| Database + API e2e (build, deploy, drift, seed, seed coverage, integrity, API, tenancy, RLS, enterprise seed), single-tenant e2e + RLS, analytics-consumer e2e | ✅ | |
| Browser e2e (build, deploy, seed, install, web, admin and merchant suites) | ✅ | |
| Unit tests | ❌ **apps/docs only** | Every other workspace passes. apps/docs fails 3 tests on `docs/architecture/data-table-unification-plan.md` (no front matter; §7). |
| Build | ❌ **apps/docs only** | Same cause: the docs build cannot render `/` while that file has no front matter. |
| Bundle budgets | ❌ | Measures the docs build output, so it fails because the build did. |

**Root cause of all three ❌:** one untracked file from the data-table thread (§7). It is that thread's file, so it was left untouched. Once it has front matter, or moves to `docs/history/`, rerun `pnpm ci:local`. The upgrades themselves broke nothing that remains unfixed.
