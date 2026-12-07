# Pass 1 — Break it like a user

Date: 2026-12-05. Target: the **throwaway local "staging" stack** the owner approved in preflight (not the dev stack, not production).

## The target, proven

| Thing | Value |
|---|---|
| API | `http://localhost:18080` — `NODE_ENV=production`, `APP_URL` loopback (the app's own "production build on localhost" mode) |
| Web / admin / merchant | `http://localhost:13000` / `13001` / `13003` — `next build` + `next start`, built with those URLs baked in |
| Database | `nestjs_nextjs_turborepo_starter_kit_audit_staging` (fresh: migrations + `db:seed --scenario development`) |
| Redis | `redis://localhost:6379/7`, namespace + BullMQ prefix `audit-staging` (dev uses db 0) |
| Email | Mailpit only (`EMAIL_PROVIDER=mailpit`, no `EMAIL_TEST_TO`, no Resend key) |
| Payments | **No gateway configured.** Production mode refuses the fake gateway (`PAYMENTS_FAKE_SECRET`), and I didn't wire your HitPay sandbox key into a second app |
| Env file | `scratchpad/audit-staging/api.env`: fresh random secrets; the DB password comes from your shell, never written |
| Harness | Node scripts in `scratchpad/audit-staging/` (`lib.mjs`, `pass1-*.mjs`). Each check's **expected result is written in code before it runs** |
| Evidence | `scratchpad/audit-staging/evidence/` (JSON + PNG per check). API logs: `tasks/bpe0l860m.output` (first boot), `tasks/bxjbmvyqt.output` (second boot) |

Scratchpad root: `/private/tmp/claude-501/-Users-patel-Desktop-Bishen-NextJS-nestjs-nextjs-turborepo-starter-kit/51955ba1-f092-44d6-a6ed-0d1725950122/`

### Honesty notes on method

| Note | Effect |
|---|---|
| The per-IP rate limit is a real control, and the harness hit it from one IP. Before each check I cleared **only** `audit-staging:rl:*` in Redis db 7 | Checks measure their own behaviour. A3/A4 still measured the throttle itself first |
| For A5 I moved one reset token's `expiresAt` into the past **in the throwaway DB**, to simulate an hour passing | The only direct DB write made to drive a check |
| Seeding: the seed **refused** `NODE_ENV=production` (a pass, see A11). I seeded that one throwaway DB with `NODE_ENV=test` | — |
| From about 16:48 to 17:05 another session's Vitest run (21 workers) pushed the laptop's load average to **336** | Timing-sensitive failures in that window are recorded as *needs validation*, not as app bugs (A12) |
| The first servers were stopped by the tool's 30-minute background limit and restarted (same env, same DB) | No effect on results; both logs kept |
| Harness bugs I fixed and re-ran (missing `X-Mutation-Intent` header, wrong field names, wrong selectors) | Only the final runs below count. Earlier failed runs are not reported as app failures |

## Results

Severity applies only to fails (see `triage.md` for the levels).

| # | Check | What I did | Expected | Actual | Result | Sev | Evidence |
|---|---|---|---|---|---|---|---|
| A1 | Sign up with an already registered email | Fresh signup, then `user@example.com` and `USER@Example.com` | Same outward answer (no enumeration), no second account, no 500 | All three `201 success`, same body shape | **pass** | | `A1-duplicate-signup.json` |
| A2 | Submit every form empty (API) | `{}`, `""` and broken JSON to 12 public POST endpoints | 4xx with field messages, never 500 | All 4xx (`VALIDATION_ERROR`) | **pass** | | `A2-empty-forms.json` |
| A2b | Submit every form empty (browser) | Pressed submit on 7 empty auth forms (web/admin/merchant) | Field errors, no API call | Native "Please fill out this field" blocks submit; 0 API calls on all 7 | **pass** | | `A2b-*.png`, `A2b-empty-forms-ui.json` |
| A3 | Wrong password again and again | Throwaway account: 5 wrong tries, then 7 more with the IP throttle cleared each time, then the right password | IP throttled and/or account locked; right password refused while locked; generic message | IP: `429` from the 4th try when other traffic counts toward it. Account: locked after 5 (right password then `401` generic). Unknown email gets an identical `401`. A "temporarily locked" email was sent | **pass** | | `A3-wrong-password.json` |
| A4 | Several reset links in a row | 5 rapid requests, then 4 for one account (throttle cleared), then used the first and last links | Throttled; only the newest link works | `429` from the 4th rapid request. First link `{valid:false}` and reset refused `401`; newest link `{valid:true}` | **pass** | | `A4-reset-links.json` |
| A5 | Open an expired reset link | Token's `expiresAt` set 1 min in the past, then validate + use | Refused; password unchanged | `{valid:false}`, reset `401 Invalid or expired`, old password still signs in | **pass** | | `A5-expired-reset.json` |
| A6a | Protected pages signed out (API) | 11 protected GETs, no cookie and garbage bearer | 401, no data | 10 × `401`. `operations/backups/{id}/file` gives `400` because it is public by design and gated by a one-time `ticket` (`operations-backups.controller.ts:173-188`) | **pass** | | `A6a-protected-signed-out.json` |
| A6b | Protected pages signed out (browser) | 12 web/admin/merchant private pages in a cookieless browser | Login page, no private data in HTML | All 12 redirect to `/auth/login`; no private strings in the HTML | **pass** | | `A6b-protected-ui.json` |
| A7 | Log out, then press Back | `/dashboard` → `/dashboard/wallet` → Logout → Back ×2 → reload | No dashboard data on Back; reload stays out | Back gives `/auth/login?redirect=…` then `about:blank`; no user data; reload stays out | **pass** | | `A7-logout-back.json`, `A7-back-*.png` |
| I1 | Upload the wrong file type | `text/html` intent; HTML bytes declared `image/png`; SVG-with-script declared `image/png`; a real 256×256 PNG as control | Refused; never READY | `text/html` → `400`. Both disguised files → `400 FILE_CONTENT_TYPE_MISMATCH` at upload. Control PNG completes `201` (a 1×1 PNG is refused for size, `FILE_IMAGE_DIMENSIONS_INVALID`) | **pass** | | `I1-wrong-type.json` |
| I2 | Upload over the size limit | Declared 50 MB; declared 1 KB but sent 6 MB | Refused, no 500 | `400` at intent; `400 FILE_SIZE_MISMATCH` at upload | **pass** | | `I2-oversize.json` |
| I3 | Paste very long text into every field | 200,000 chars into 7 fields | 4xx each; never 500 | **Signup `fullName` → `500 INTERNAL_ERROR`** (log: Prisma "value too long for the column"). Profile/phone/email → `400`; login password → `401`; search → `431`; saved view → `403` (admin-only) | **fail** | Low | `I3-long-text.json`; log correlation id `zkb67zTt4IMHEX8ZeKt7B` |
| M1 | Double-click submit (claim a reward) | Two simultaneous `POST /claims` with one code, on a reward with **no per-customer limit** | One claim | **Two claims created, two stock units taken** (`28` → `26` remaining). The API has no duplicate-submit guard on claims. The limit-1 case holds (M1b) | **fail** | Low | `M1-double-claim.json` |
| M1b | Double-click on a limit-1 reward (added) | Three simultaneous claims on "Free coffee — Grand Opening" (`maxUsePerUser: 1`) | Exactly one | One `201`, two `409 CLAIM_LIMIT_REACHED`; stock −1; a later 4th try `409` | **pass** | | `M1b-limit-one-race.json` |
| M2 | Refresh mid-transaction (claim) | Started a claim, aborted at 5 ms, re-submitted | Exactly one claim | **Two claims.** The aborted request had already committed, and the retry made another (same cause as M1) | **fail** | Low | `M2-refresh-mid-claim.json` |
| M3 | Slow connection (plus double-click on it) | CDP "Slow 3G" (400 ms RTT, 50 KB/s): landing page, then double-click Create account | Usable; button disables; one request | One signup POST; button disabled while pending. Landing page took **28.9 s** to `load` | **pass** | | `M3-slow.json`, `M3-slow-signup.png` |
| M4 | Cut the connection halfway (profile save) | Aborted `PATCH /auth/profile` at 3 ms, five times | Old or new value, never a mix, no 500 | Always the old name (aborts landed before processing); no errors | **pass** | | `M4-cut-connection.json` |
| M5 | Double-click **Pay** | — | One payment | No gateway on this stack (production mode refuses the fake gateway) | **not run** | | Steps below |
| R1 | Every page on a small phone | iPhone SE 375×667: 6 public + 7 signed-in web pages + admin and merchant login | No horizontal scroll | 15 pages, none wider than 375 px | **pass** | | `R1-small-phone.json`, `R1*.png` |
| R1b | Landing page request health (added) | Web `/`, signed out and in; recorded failed requests and 4xx/5xx | None unexpected | None | **pass** | | `R1b-landing-requests.json` |
| R2 | Keyboard only | Tabbed through web login; typed credentials; Enter | Logical order, visible focus, Enter submits | language → theme → email → password → forgot → Sign in → passkey → magic link → sign up; all show a focus ring; Enter submits | **pass** | | `R2-keyboard.json` |
| R3 | Images turned off | Blocked all images on `/`, a reward page, dashboard, wallet | Usable; every `<img>` has alt | 16 images, all with alt; layout intact | **pass** | | `R3-*.png`, `R3-images-off.json` |
| R4 | Missing and broken URLs | 8 bad paths/ids across three apps plus API `/nope` | Friendly 404 page **with HTTP 404**, no stack | Friendly page everywhere, no stack traces. But **only `/does-not-exist` returns HTTP 404**; unknown reward, claim, tenant and admin pages answer **HTTP 200** with the not-found UI (soft 404) | **fail** | Low | `R4-broken-urls.json` |
| R5 | Every empty state | Brand-new customer: wallet, activity, notifications, referrals, tier, dashboard | Says empty, offers a next step | Wallet: "No claims yet — Browse local rewards…"; activity: "No spending yet…"; referrals: "No one has registered…". Notifications has no explicit empty text the pattern caught; no errors anywhere | **pass** | | `R5-*.png`, `R5-empty-states.json` |
| R6 | Every major browser | — | Works in Chromium, Firefox, WebKit | Only Chromium is installed (the R checks above ran in it). Firefox/WebKit not run | **not run** (partly) | | Steps below |
| T1 | Signup, payment, reset emails arrive and read right | Read every email Mailpit got for `@audit-staging.example.com` | All kinds arrive; links on app host; no `undefined`/`{{` | 6 kinds (verify email, sign-in code, reset, 2FA enabled, claim code, account locked): text + HTML parts, links on `localhost:13000`, no placeholders. **Payment emails not produced** (no gateway) | **pass** (payment part not run) | | `T1-emails.json` |
| T2 | Errors actually get logged | Looked up I3's 500 by correlation id | Logged at ERROR with cause; body leaks nothing | Logged with id + `PrismaClientKnownRequestError`; body only "An unexpected error occurred." Side note: **127 ordinary 401s were logged with full stack traces** at WARN (noise) | **pass** | | `T2-logging.json` |
| T3 | No private data in the browser console | Scanned all 116 console messages from every browser check | No tokens, passwords, emails, codes | 0 private hits. The 59 errors are expected 401s (signed-out probes) and the images I blocked in R3 | **pass** | | `T3-console.json` |
| T4a | Access gone after logout | Copied all cookies, logged out, replayed them | 401 on `/me` and `/refresh` | `401 SESSION_REVOKED`, `401 REFRESH_TOKEN_REVOKED` | **pass** | | `T4a-logout-replay.json` |
| T4b | Access gone after account deletion | `POST /me/erasure` with password, replayed old cookies, signed in again | Old sessions dead | Old cookies `401` on both. Signing in again during the 30-day grace window gives a working session (by design: "erased after 30 days unless you cancel") | **pass** | | `T4b-erasure.json`, `T4b-after-relogin.json` |
| T5 | A backup restores cleanly into staging | `pg_dump --format=custom` (ADR 068's format) of the audit DB → `pg_restore --exit-on-error` into a second throwaway DB | Exit 0; same tables, policies, triggers, rows | Exit 0; 149 tables, 425 RLS policies, 376 triggers, users 79, claims 3,287, rewards 1,227, RLS on: identical. Restored on the **same** cluster, where the app roles already exist; see NV-2 | **pass** | | `T5-backup.dump`, `T5-restore-stderr.txt` (empty) |

### Added flows (not on the 25-item list)

| # | Check | What I did | Expected | Actual | Result | Sev | Evidence |
|---|---|---|---|---|---|---|---|
| A8 | Overload answer | First requests right after boot hit `@fastify/under-pressure` | `503` + `Retry-After` | **`500 INTERNAL_ERROR`** (with `retry-after: 10`). The global filter maps the plugin's 503 to 500 | **fail** | Low | API log (first boot) lines 27–54, correlation `riaa3M_7pTCJaNZsegi8C` |
| A9 | TOTP replay | Reused the code just used to enable 2FA, in the same 30 s window | Refused | `401 Invalid 2FA code`; the next window's code works | **pass** | | `lib.mjs` run output |
| A10 | Enabling 2FA ends other sessions | Used the pre-2FA session after enabling | Refused | `401 TOKEN_VERSION_MISMATCH` | **pass** | | probe output |
| A11 | Seeding refuses production | `db:seed` with `NODE_ENV=production` | Refused | `SeedRefusedError: Refusing to seed: NODE_ENV is "production"` | **pass** | | command output (preflight log) |
| A12 | Login under DB pool pressure | Observed at load average ≈336 | Request succeeds, or fails before committing | `POST /auth/login/2fa` **committed but answered `500 AuditLogWriteError`** ("processed but could not be recorded in the audit log"); 23 pool timeouts | **needs validation** | — | API log (first boot) ~line 3160–3400 |
| X1 | Another customer's claim by id | Second customer: `GET` and `POST …/qr` on the M1 customer's claim | 404, same as a missing claim | `404 CLAIM_NOT_FOUND` on both, identical to a non-existent id | **pass** | | `X1-claim-idor.json` |
| X2 | Merchant reads another merchant's tenant | KL owner: 7 endpoints × 3 slugs for Jonker | 403/404, no data | All `404` (`Tenant not found` / route not found) | **pass** | | `X2-cross-tenant.json` |

### Tally

| Result | Count |
|---|---|
| pass | 31 |
| fail | 5 (I3, M1, M2, R4, A8), all Low |
| needs validation | 1 (A12) |
| not run | 2 (M5 Pay, R6 Firefox/WebKit) |

### How to run the "not run" checks yourself

| Check | Exact steps |
|---|---|
| M5 Double-click Pay | 1. On a real staging deploy (`NODE_ENV=production`, non-loopback `APP_URL`) set `HITPAY_API_KEY=test_…`, `HITPAY_SALT`, `HITPAY_SANDBOX=true`. 2. Sign in to the merchant app as a tenant owner, open `/t/<slug>/payments/new`, fill it, and double-click **Create**. 3. Expect one row in `/t/<slug>/payments` and one payment request in the HitPay sandbox dashboard. 4. Repeat with DevTools → Network → Offline toggled mid-request, then retry. |
| R6 Firefox/WebKit | `pnpm exec playwright install firefox webkit`, then in `scratchpad/audit-staging/pass1-browser.mjs` swap `chromium` for `firefox` / `webkit` and run `node pass1-browser.mjs` with the audit stack up. |

## Everything created on the throwaway stack (for clean-up)

| Item | Where | Clean-up |
|---|---|---|
| Database `nestjs_nextjs_turborepo_starter_kit_audit_staging` | local Postgres | `DROP DATABASE` |
| Database `nestjs_nextjs_turborepo_starter_kit_audit_restore` (T5) | local Postgres | `DROP DATABASE` |
| ~40 accounts `*@audit-staging.example.com`, claims, OTP holds, one erasure request, 2FA enrolments | inside the audit DB | dropped with the DB |
| Redis keys `audit-staging:*` | Redis db 7 | `redis-cli -n 7 FLUSHDB` |
| Avatar uploads | `apps/api/.object-storage/local-private-bucket/staging/users/*` (git-ignored) | delete that `staging/` folder |
| ~90 Mailpit messages to `@audit-staging.example.com` | Mailpit (Docker) | Mailpit UI → search → delete |
| **Production builds with the audit ports baked in** | `apps/web/.next`, `apps/admin/.next`, `apps/merchant/.next` (build output, not `.next/dev`), `apps/api/dist`, package `dist/`s | rebuild (`pnpm build`) before using `next start` yourself. Your `next dev` servers are unaffected |
| Four servers on 18080/13000/13001/13003 | background processes of this session | stopped at the end of the audit |
| Dump file `T5-backup.dump` (19 MB, dummy data) | scratchpad | goes with the scratchpad |
