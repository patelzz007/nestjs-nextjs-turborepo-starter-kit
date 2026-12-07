# Triage and fix plan (awaiting approval; nothing has been fixed)

Severity = likelihood × impact **as demonstrated**. Only confirmed records carry one (`audit/findings.json`).

## Counts

| Bucket | Count | IDs |
|---|---|---|
| Critical | 0 | — |
| High | 0 | — |
| Medium | 2 | F-01, F-02 |
| Low | 5 | F-03, F-04, F-05, F-06, F-07 |
| Info | 0 | — |
| Needs validation | 4 | NV-01, NV-02, NV-03, NV-04 |
| Hardening notes | 5 | H-01 … H-05 |
| Rejected (kept on record) | 14 | R-01 … R-14 |

**Blocks launch: nothing at Critical/High.** Two things should still happen before launch: F-01/F-02, the two open redirects (Medium; cheap to fix), and the NV-01 answer (it turns into Critical if that password is real).

## Fix plan, in severity order (smallest change at the last trusted decision point)

| Order | ID | Fix | Where | Regression test | Rerun |
|---|---|---|---|---|---|
| 1 | F-01 + F-02 | One shared post-login redirect resolver, modelled on admin's `resolveSafeAdminRedirect`: parse first; refuse backslash and control characters (raw and decoded); require the **resolved** origin = app origin; check the **resolved** pathname against the app's allow-list; return the normalised `pathname+search+hash`. Web, merchant and admin all import it | New function in a shared web package (e.g. `packages/client` or `@kit/identity` web utilities); call sites `apps/web/proxy.ts:167`, `apps/web/app/auth/login/page.tsx:20`, `apps/merchant/proxy.ts:147`, admin's resolver | Table test of the 20 payloads from `redirect-probe.mjs` (each app's prefixes) asserting the resolved host; proxy test asserting `Location` host; a test that each proxy imports the shared resolver | Pass 2 U3 probe (`redirect-probe.mjs`) |
| 2 | F-03 | `SignupSchema.fullName` and `TenantTeamInviteRegisterAcceptSchema.fullName` → `UserFullNameSchema` | `packages/shared/src/contexts/identity/schemas/auth.ts:39`, `packages/shared/src/contexts/tenancy/schemas/tenant.ts:556` | Schema tests (101 chars, `\n` → invalid; trims); API e2e: signup with a 101-char name → `400`; plus the new tooling test "every request string field has a max" with a ratchet allow-list of the other 96 fields | Pass 1 I3; pass 2 U2 scan |
| 3 | F-04 | Exception classifier for `@fastify/under-pressure` (`code: FST_UNDER_PRESSURE`) → `503 SERVICE_UNAVAILABLE`, `Retry-After` kept | `packages/http/src/errors/exception-mapper.ts` (new classifier) + `API_FRAMEWORK_CLASSIFIERS` | Mapper unit test; API e2e with thresholds forced low → 503 | Pass 1 A8 |
| 4 | F-05 | Require `Idempotency-Key` on `POST /claims` (reuse `IdempotencyInterceptor`/`@Idempotent`); web + mobile send one per attempt | `apps/api/src/contexts/claims/presentation/http` controller; `apps/web/contexts/rewards/components/detail/claim-flow.tsx`; mobile claim flow (same code in both repos per your rule) | e2e: two concurrent claims with the same key → one claim, same response, stock −1; client tests that a key is sent | Pass 1 M1, M2 |
| 5 | F-06 | Current terms/privacy versions owned server-side (shared constant/config); `accept` refuses other versions; `hasAccepted` compares to current | `legal-acceptance.aggregate.ts`, `accept-legal-terms.handler.ts`, shared constant used by web's `claim-flow.tsx:24-25` | Handler tests: unknown version → 400; bumping the current version makes `hasAccepted` false | Pass 2 U19 probe |
| 6 | F-07 | Call `notFound()` when the record is missing so the status is 404 | web `rewards/[rewardId]`, `dashboard/wallet/[claimId]`, admin catch-all, merchant `t/[tenantSlug]` layouts | Browser tests asserting HTTP 404 | Pass 1 R4 |

Every fix also runs the repository's completion gate (`format`, `lint`, `typecheck`, `test`, `test:e2e`, `ci:local`) once at the end, per your "full gate once" rule.

## Backlog (Low/Info/hardening, after the fixes above)

| ID | Item |
|---|---|
| H-01 | **Rotate the HitPay live key and salt** (they were printed into this session's transcript); keep live keys out of local `.env` |
| H-02 | Scope the refresh cookie path to the auth routes |
| H-03 | Log 4xx without stack traces |
| H-04 | Lockout that a second factor can bypass, or progressive delay |
| H-05 | `minimatch` advisories: picked up with the next Expo SDK bump |
| — | Pass 3 proposal: cut `rules/` to the judgment core and add the new lints/tests listed there |

## Needs validation: one owner, the exact check, a date

| ID | Owner | Exact check | Date |
|---|---|---|---|
| NV-01 Real Gmail + `HelloWorld_123` in the public repo | Bishen (repo owner) | Confirm whether that password is or was used for the real Google account or any deployed environment. Either way, replace the entry with an `example.com` address and treat the password as burned | 2026-12-08 |
| NV-02 SSRF via NAT64/6to4 | Bishen (infra) | On each deployment's API host: `ip -6 route get 64:ff9b::a9fe:a9fe` and `ip -6 route get 2002:a9fe:a9fe::1`. A route means exploitable (would become High). Add the ranges to `ip-classification.ts` regardless | 2026-12-12 |
| NV-03 500 after a committed login when the audit write starves | Bishen (platform) | `apps/load-runner` k6 against a real staging API at the production `DB_POOL_MAX` on an idle host; count `AuditLogWriteError` / "Unable to start a transaction" | 2026-12-19 |
| NV-04 Restore onto a fresh cluster | Bishen (ops) | Fresh `postgres:18.7` container → `prisma/rls/01-roles.sql` → `pg_restore --exit-on-error` the dump; also without the roles step, to confirm the runbook prevents that failure | 2026-12-19 |

## What was not run, and why

| Item | Why | How to run it |
|---|---|---|
| A real staging environment | None exists; you approved a throwaway local production-mode stack instead | Re-run `pass1-*.mjs` with `API`/`ORIGIN` pointed at staging (`lib.mjs` refuses anything but `:18080` until that guard is edited) |
| Double-click **Pay** (M5) and payment emails | No gateway on the stack (production mode refuses the fake gateway) | See `pass1.md` steps (HitPay sandbox on staging) |
| Firefox / WebKit (R6) | Only Chromium installed; no downloads during the audit | `pnpm exec playwright install firefox webkit`, swap the engine in `pass1-browser.mjs` |
| Independent sub-agent hunters/verifiers | Your standing rule; disproofs ran in-thread | Re-run pass 2 with isolated verifiers if you allow it |
| Mutating-endpoint access sweep, RLS e2e, client-IP spoofing, magic link/passkeys/MFA recovery, other webhooks, Next server actions, mobile, Go programs | Time and scope; listed in `pass2.md` §4 | Next pass 2 run, starting with client-IP trust (`X-Forwarded-For` → rate-limit key) |
| Pass 3 A/B/C experiment | Needs 18 isolated agent runs + a judge, and code edits | Steps in `pass3.md` §4 |

## Clean-up still pending (your call)

The two throwaway databases, Redis db 7, the `staging/` upload folder, about 90 Mailpit messages, and the Next/API **build outputs that still have the audit ports baked in** (run `pnpm build` before your own `next start`). Full list in `pass1.md`. I haven't removed any of it: "drop" and "delete" are your decision, and your rules say no `rm -rf`.
