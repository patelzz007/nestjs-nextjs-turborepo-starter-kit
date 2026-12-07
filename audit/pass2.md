# Pass 2 — Break it like an attacker

Date: 2026-12-05. Source: the working tree of `main`. Observed results: the throwaway production-mode stack from pass 1.
**Records:** `audit/findings.json` is the source of truth. This report is written only from those records.

## How this pass was run (and its limits)

| Brief asked for | What I did | Why |
|---|---|---|
| Separate sub-agent hunters + a coverage critic | One in-thread hunter working through the ledger, then a written coverage review (below) before wave 2 | Your standing rule "no sub-agents", which you confirmed for this audit |
| A fresh agent that tries to disprove each candidate | A separate in-thread step per candidate: start from the claim alone, re-read the cited source from scratch, name any layer that would stop it, then observe on the throwaway stack where possible | Same. **Weaker independence than real isolated verifiers.** I wrote the claim and also tried to break it |
| Fresh agent re-checks file:line before reporting | Re-read every cited range against the current source (all matched; one line number corrected: `demo-accounts/src/index.ts:88`) | Same |
| Target code only in a sandbox: no network, empty env, read-only repo | Observed checks ran against the throwaway stack (localhost only, Mailpit only, no gateways). One classifier probe ran the real function with no network. **It needed a temporary file inside the repo (`apps/api/.audit-ssrf-probe.ts`), deleted right after.** That was a brief edit to the working tree | Disclosed as a deviation from "change nothing" |
| One allowed lookup: lockfile vs advisory DB | `pnpm audit --prod` | — |
| Never probe the live site or real users' data | Nothing outside localhost was touched; GitHub was used only for `gh repo view` (visibility of your own repo) | — |

## 1. Map

### Architecture

| Component | What it is | Faces |
|---|---|---|
| `apps/api` | NestJS 12 on Fastify, Prisma 7, PostgreSQL 18 with RLS (`app_runtime` role, 425 policies), Redis (BullMQ, rate limits, cache), RabbitMQ/Kafka (outbox, analytics) | Internet (browsers, mobile, POS terminals, payment/GitHub/Resend/Notion/Twilio webhooks, server agent) |
| `apps/web` | Next 16 consumer app (rewards, wallet, claims) | Internet |
| `apps/merchant` | Next 16 merchant app (tenant-scoped `/t/[tenantSlug]`) | Internet |
| `apps/admin` | Next 16 platform admin (users, operations, releases, audit) | Internet (admin users) |
| `apps/mobile` | Expo app (bearer tokens in body, deep-link social return) | Internet |
| `apps/analytics-consumer` | Kafka → Postgres projections (own DB login) | Internal bus |
| `apps/server-agent`, `apps/load-runner`, `apps/security-doctor` | Go programs (metrics agent, k6 runner, CLI) | Internal / operator |

### Trust boundaries

| # | Boundary | Control at the boundary |
|---|---|---|
| B1 | Browser → API | CORS allow-list, `X-Mutation-Intent` + Origin check (CSRF), HttpOnly/Secure/Lax cookies, guard chain below |
| B2 | Anonymous → authenticated | `APP_GUARD_ORDER`: outdated app → pre-auth IP throttle → API key → JWT (+ revocation `tokenVersion`/`sid`, impersonation liveness) → principal throttle → restricted session (email + MFA enrolment) → authorization |
| B3 | Customer → merchant/admin | Explicit operation → permission map; tenant role capabilities |
| B4 | Tenant A → tenant B | Tenant slug resolution + RLS tenant context + `TENANT_ROLE_CAPABILITY_REQUIRED` |
| B5 | POS terminal → API | Merchant API key (`Authorization: Bearer mk_live_…`/`X-API-Key`) + `X-Terminal-Id`, idempotency key |
| B6 | Third party → API (webhooks) | `@kit/signature` per provider, `@SkipMutationIntent`, `webhook` rate limit |
| B7 | API → internet (outbound) | `GuardedHttpClient`: DNS resolve + IP classification + connect-time pinning, no redirects |
| B8 | Next apps → user navigation | Post-login `?redirect=` allow-lists (three separate implementations) |
| B9 | Files | Signed upload tickets, size/MIME/sniffing/dimension checks, malware scan (off on this stack), private/public buckets |

### Where input enters

| Entry | Count / notes |
|---|---|
| HTTP operations | 529 (admin 188, tenants 102, auth 64, geo 31, github 30, notifications 21, integration 13, files 10, …) |
| Public (`@Public`) controllers | 24 (auth, magic link, passkeys, sessions, social, 2FA, files local transfer, payment callbacks, GitHub/Resend/Notion/notification webhooks, operations agent/backups/status, POS redemptions/terminals, onboarding, team invite, health/version) |
| Query strings to Next proxies | `redirect=` on all three apps' `/auth/login` |
| Webhook bodies | Billplz (form), CHIP, HitPay, fake, GitHub, Resend, Notion, Twilio |
| Kafka topics | analytics consumer |
| Deep links | mobile social return (`SOCIAL_SIGN_IN_MOBILE_SCHEMES`) |

## 2. Coverage ledger

Depth: **observed** = hit on the throwaway stack; **source** = full trace in code; **sweep** = pattern scan only; **—** = not covered.

| Unit | Wave 1 | Wave 2 | Records |
|---|---|---|---|
| U1 Sessions, cookies, lockout, TOTP, logout/erasure revocation | observed | — | R-11, R-13, H-02, H-04 (+ pass 1 A3–A7, A9, A10, T4) |
| U2 Input validation (length, control chars, empty bodies) | observed | sweep (98 unbounded string fields) | F-03 |
| U3 Post-login redirects (web, merchant, admin) | source + observed | observed (merchant, signed in) | F-01, F-02, R-10 |
| U4 Social sign-in return URLs | — | source | R-10 |
| U5 Files: type, size, sniffing | observed | — | pass 1 I1, I2 |
| U6 Outbound HTTP / webhook SSRF | source + sandboxed probe | — | R-06, NV-02 |
| U7 Payment callbacks | source | — | R-01 |
| U8 Operations: backups ticket, status page | source + observed | observed (public status) | pass 1 A6a, R-05 |
| U9 POS redemptions | — | observed (race, cross-tenant) | R-02 |
| U10 Claims: limits, races, OTP, IDOR | observed | — | F-05, R-03, R-04, R-13 |
| U11 Exports (CSV/XLS) | source | — | R-07 |
| U12 Impersonation | source | — | R-08 |
| U13 Access control bulk (customer→admin, cashier→owner, tenant→tenant) | observed (cross-tenant) | observed (113 GETs) | R-05 |
| U14 Payment create `returnUrl` | source | — | R-10 |
| U15 Obvious sweep: secrets, keys, TODO auth, debug routes, deps, CORS | sweep + observed | — | NV-01, H-01, H-05, R-11, R-12 |
| U16 Logging, error mapping, audit under pressure | observed | source | F-04, NV-03, H-03 |
| U17 Email/HTML injection (names, broadcasts) | source | observed | R-09 |
| U18 GitHub integration proxy | — | source | R-14 |
| U19 Legal acceptance | source | observed | F-06 |
| U20 Reset/verify token storage | source | — | R-13 |

### Coverage review between waves (in-thread critic)

After wave 1 the thinnest units were U4 (social), U9 (POS: untouched), U13 (only one cross-tenant pair), U17 (names untested), U18 (GitHub) and U19 (unobserved). Wave 2 went at exactly those.

## 3. Results

### Confirmed (the only records with a severity)

| ID | Finding | Sev | Source | Observed |
|---|---|---|---|---|
| F-01 | Open redirect after sign-in on **web** | **Medium** | `apps/web/contexts/identity/lib/routes.ts:64-70`, `apps/web/proxy.ts:167-170` | `?redirect=/dashboard/..//evil.com` → `307 http://evil.com/` |
| F-02 | Open redirect after sign-in on **merchant** | **Medium** | `apps/merchant/contexts/identity/lib/routes.ts:66-73`, `apps/merchant/proxy.ts:147-149` | `?redirect=/team-invite/..//evil.com` → `307 http://evil.com/` |
| F-03 | Signup/invite name bypasses `UserFullNameSchema`: >100 chars → 500; control chars stored | Low | `packages/shared/src/contexts/identity/schemas/auth.ts:39`, `…/tenancy/schemas/tenant.ts:556` | 200k and 130-char names → 500; CR/LF name stored |
| F-04 | Load-shed 503 reported as 500 | Low | `packages/http/src/errors/exception-mapper.ts:209-227` | `500 INTERNAL_ERROR` + `retry-after: 10` at boot |
| F-05 | Claims have no duplicate-submit guard | Low | `claim-reward.handler.ts:53-66` | Two simultaneous / abort+retry → 2 claims, −2 stock |
| F-06 | Legal acceptance accepts any version | Low | `legal-acceptance.aggregate.ts:24-29` | `0.0-never-published` → 201 |
| F-07 | Soft 404s (HTTP 200 for missing records) | Low | three apps' dynamic pages | 6 routes → 200 not-found page |

### Needs validation (one fact missing, no severity)

| ID | Claim | Missing fact | Check to run |
|---|---|---|---|
| NV-01 | Real Gmail + password `HelloWorld_123` in the **public** repo (`packages/demo-accounts/src/index.ts:88`, on `origin/main`) | Is that password used for the real Google account or any deployed environment? | Owner confirms. Replace the entry either way; history keeps the old one |
| NV-02 | SSRF guard misses NAT64 / 6to4 / IPv4-compatible IPv6 | Does a deployment host route `64:ff9b::/96` or `2002::/16`? | `ip -6 route get 64:ff9b::a9fe:a9fe` on the API host |
| NV-03 | A committed login answered 500 because its audit write starved for a DB connection | Does it happen on a healthy host? | `apps/load-runner` k6 against staging at the production `DB_POOL_MAX`; grep `AuditLogWriteError` |
| NV-04 | Backup restore only proven onto a cluster that already has the app roles | Does the restore runbook create roles first? | Fresh `postgres:18.7` container → `01-roles.sql` → `pg_restore --exit-on-error` |

### Hardening notes (another layer already stops the attack, or no attack)

| ID | Note |
|---|---|
| H-01 | HitPay **live** key + salt in the local, git-ignored `apps/api/.env` (commented). Also printed into this transcript. **Rotate.** |
| H-02 | Refresh cookie has `Path=/`; could be scoped to the auth routes |
| H-03 | Expected 401s logged at WARN with full stack traces (127 in one run) |
| H-04 | 5 wrong passwords lock any known account for 15 min (IP throttle is layer A) |
| H-05 | 2 moderate `minimatch` advisories in Expo build tooling (not runtime-reachable) |

### Rejected (kept so they aren't raised again)

| ID | Claim disproved |
|---|---|
| R-01 | Forged/tampered payment callbacks: constant-time signatures, amount-mismatch guard |
| R-02 | POS double-spend / cross-tenant redemption: 5-way race → one 201, four 409 |
| R-03 | Per-customer claim limit race: one 201, two 409 |
| R-04 | Claim IDOR: 404, same as non-existent |
| R-05 | Customer→admin, cashier→owner, tenant→tenant GETs: all 403/404 except the public status page |
| R-06 | SSRF base case: pinned IP, no redirects, private/metadata blocked |
| R-07 | CSV/XLS formula injection: neutralised server- and client-side |
| R-08 | Impersonating super admin/self/inactive users |
| R-09 | Email header/HTML injection via names or broadcasts |
| R-10 | Open redirect on admin login, social return, payment `returnUrl` |
| R-11 | Weak cookies, wildcard CORS, debug/docs routes in production |
| R-12 | Secrets/keys/.pem/.env or "TODO auth" in the repo |
| R-13 | Brute-forcing reset/OTP/TOTP; reusing reset links |
| R-14 | GitHub picture proxy traversal/SSRF |

## 4. Still uncovered after both waves

| Area | Why it matters | Depth reached |
|---|---|---|
| **Mutating** admin/owner endpoints (POST/PATCH/DELETE ×~300) | The bulk sweep was GET-only; a missing mapping on a write is the higher-impact case | — (route-coverage tests exist in `apps/admin/lib/navigation/__tests__`, not re-verified) |
| RLS policies at the DB level (direct `app_runtime` queries) | Defence in depth for tenant isolation | — (repo has `test:e2e:rls`, not run here) |
| Inbound webhooks other than payments: GitHub, Resend, Notion, Twilio, server-agent | Public, signature-gated | sweep only (shared `@kit/signature`) |
| Client-IP trust (`X-Forwarded-For` → rate-limit key) | A spoofable IP would bypass every per-IP throttle | — **Top of the list for the next run** |
| Magic link, passkeys/WebAuthn, MFA recovery, support access | Account-takeover surface | pass 1 only (none exercised) |
| Merchant onboarding documents (token-gated uploads), team invite acceptance | Public token flows | partial (invite token reached; F-03) |
| Feature flags / releases / experiments admin | Admin-only | — |
| Next.js server actions, image optimiser, `next.config` remote patterns | SSRF/XSS on the app servers | — |
| Mobile app (Expo), Go programs (agent, load runner, security-doctor), analytics consumer (Kafka input) | Separate trust boundaries | — |
| Firefox/WebKit behaviour; real S3/CloudFront file path (stack used the local driver) | Production differs | — |
| Local storage driver tokens (`files/local-download`, `local-upload`) | Development-only; refused on deployed production | source glance |
