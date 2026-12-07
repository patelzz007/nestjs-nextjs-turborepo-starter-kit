# Pass 0 — Preflight

Date: 2026-12-05. Run by: Claude (Opus 5.5), read-only. Nothing was written to any database, server or provider.

## Verdict: STOPPED — no staging target exists

The audit brief has two blanks that were never filled in: `[staging URL]` and `[file]` (the test accounts file). I found no
staging deployment anywhere in the repo. The only `staging` hostnames are placeholders (`https://staging-admin.example.com`,
`https://staging-merchant.example.com`) or a provider's sandbox (`https://staging-api.chip-in.asia/api`).

The only running stack is the **owner's local development stack**. It is not production. It is also not a disposable staging
environment, because it holds real data (see the table below). Under the rule "if anything looks like production, stop and ask
instead of guessing", I stopped before any write.

## The three things to prove before any write

| Check | Expected (written first) | Actual | Evidence | Result |
|---|---|---|---|---|
| Hostname | A staging hostname supplied by the owner | None supplied. Running stack is `localhost`: API `:8080` (200), web `:3000` (200), admin `:3001` (307), merchant `:3003` (307) | `curl -s -o /dev/null -w "%{http_code}" http://localhost:<port>/`; `lsof -iTCP -sTCP:LISTEN` | **FAIL: no staging** |
| Database name | A staging database that holds no real customer data | `nestjs-nextjs-turborepo-starter-kit` on `localhost:5432` (native Postgres), the **owner's dev DB**. API health reports `db: connected` | `apps/api/.env` `DATABASE_URL` (password masked); `curl http://localhost:8080/health` | **FAIL: dev DB with real data** |
| Payment key mode | Test keys only | HitPay `HITPAY_API_KEY=test_…`, `HITPAY_SANDBOX=true` (**test mode**). Billplz and CHIP are unset (commented out). No Stripe | `apps/api/.env` | PASS (active keys are test keys) |

### Why the dev stack does not count as staging

| Fact | Why it matters | Evidence |
|---|---|---|
| The dev DB holds the superadmin's **real GitHub OAuth link/token** | Pass 1's account-deletion, logout and cross-user checks could revoke or overwrite it | Owner's standing instruction (memory: "dev DB holds real GitHub link") |
| `EMAIL_TEST_TO` is the owner's **real inbox**, and `RESEND_API_KEY` is set | Mail goes to Mailpit right now (`EMAIL_PROVIDER=mailpit`), but one env flip would send to a real address through a paid API | `apps/api/.env` |
| `GITHUB_WEBHOOK_URL` points at a public `trycloudflare.com` tunnel | The dev API is reachable from the internet. Abuse tests would leave the machine | `apps/api/.env`; `cloudflared` listening on `127.0.0.1:20241` |
| The per-IP login rate limit has locked the owner's machine out for an hour before | "Enter the wrong password again and again" would lock the owner out of their own dev stack | Owner's standing instruction (memory: "reuse browser sessions / login limit") |
| The owner runs migrations and seeds themselves | Pass 1's "a backup restores cleanly into staging" would overwrite the dev DB | Owner's standing instruction (memory: "user runs migrations and seed") |
| The working tree has ~2,100 uncommitted changes | Any result describes the working tree, not a released build | `git status --short \| wc -l` |

### An early finding from preflight (goes into pass 2's obvious-things sweep)

`apps/api/.env` holds a **commented-out HitPay live API key and live salt** in plaintext (`# HITPAY_API_KEY=live_…`). The file is
git-ignored (`apps/api/.gitignore:3: .env*`), is not tracked (`git ls-files` shows only `.env.example` files), and has no git
history (`git log --all -- apps/api/.env` is empty). So this is **not a repository leak**. It is a live production credential
sitting in a dev file on a laptop, which pass 2 will rank formally.

Disclosure: while I read env values to prove the payment key mode, my masking regex didn't cover `SALT` or commented lines.
The live key and both salts were printed into **this session's transcript**. Nothing was sent to any outside service. If you
treat transcripts as exposed, rotate the HitPay live key and salt.

## What I have to work with

| Capability | Status | Evidence | Checks it turns into "not run" if missing |
|---|---|---|---|
| A target to test | **Missing** (no staging URL) | See above | **All of pass 1** |
| Test accounts file | **Missing** (`[file]` not supplied). `packages/demo-accounts` has seeded demo logins, but those live in the dev DB | `packages/demo-accounts/src/index.ts` | All of pass 1 |
| A browser I can drive | Available: Playwright 1.65.2 is installed, and T3 preview tools exist | `node_modules/.pnpm/playwright@1.65.2` | none |
| A way to read outgoing email | Available: Mailpit v1.31.3 in Docker (`:8025` API, `:1025` SMTP), 269 messages captured | `curl http://localhost:8025/api/v1/info` | none (only once a disposable target exists) |
| Network throttling | Available through Playwright/CDP `Network.emulateNetworkConditions` | Playwright installed | none |
| A second test account | Seeded demo accounts exist, but only in the dev DB | `packages/demo-accounts` | Cross-user checks, unless run on a disposable DB |
| A backup to restore | Feature exists (ADR 068: `pg_dump` BullMQ job, `app_backup` role), but **no staging DB to restore into** | `docs/adr/068-platform-operations-console.md:62` | "A backup restores cleanly into staging" |
| Every major browser | Only Chromium is confirmed. Firefox/WebKit binaries not checked | — | Partly: "every major browser" |
| Payment provider test mode | HitPay sandbox is configured | `.env` | none |

## What I need from you (pick one)

| Option | What it means | Pass 1 coverage |
|---|---|---|
| **A. Give me a real staging URL + test accounts file** | The brief as written | Full |
| **B. Let me build a throwaway local "staging"** | Run the API and apps on spare ports against a fresh, separately named DB (the same way `ci:local` makes throwaway DBs), seeded with demo accounts, mail to Mailpit only, tunnel and Resend unset. Your dev stack and dev DB are never touched. Everything I create is listed for clean-up | Near-full. Real-browser matrix limited to the installed engines |
| **C. Skip pass 1 for now** | Do passes 2 and 3 only (source-based, no live target needed) | None. Every pass 1 row becomes "not run" with the exact steps |

Passes 2 and 3 do not need a live target. I held them anyway, because the brief says to wait when something is missing.

Note on sub-agents: your standing instruction is "never spawn sub-agents". The brief allows for that. Each pass-2 disproof
will run as a separate in-thread step that starts from the claim alone and re-reads the source from scratch. Every record will
be labelled that way. If you want real isolated verifiers for this audit, say so explicitly, and that overrides the standing rule
for this task only.
