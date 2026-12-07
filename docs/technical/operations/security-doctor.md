---
title: The Security Doctor
description: "What the security doctor checks on a deployed database, when it runs (every push, every release before the switch, daily), what each finding means, and how to fix it."
order: 340
author: Platform Team
category: Operations
date: 1796256000000
lastUpdated: 1796256000000
editedAt: 1796256000000
coverImage: /images/covers/technical/operations/security-doctor.webp
tags:
  - operations
  - security
  - database
  - rls
---

The security doctor (`apps/security-doctor`) is a small Go program that checks a **deployed** PostgreSQL database
enforces tenant isolation the way `apps/api/prisma/security` declares it. It reads `apps/api/prisma/rls/manifest.json`
(written by `db:generate-security`), connects with `DATABASE_URL`, and only ever reads. The API's boot proof checks the
same four catalogue facts at startup; a parity test keeps the two in step ([ADR 098](../../adr/098-restrictive-tenant-boundary.md)).

## When it runs

| When | How | On a finding |
|---|---|---|
| Every push (CI, `ci:local`) | `e2e/rls/security-doctor.e2e-spec.ts`, on the throwaway database, with `--active` against the two-tenant fixture | The build fails. An inconclusive probe fails too: the fixture must have rows |
| Every release | The `doctor` step of the release, after `migrate` and the reference data, **before the switch**, with the runtime login | The release stops; the old release keeps serving |
| Daily | A server timer runs the catalogue checks with `--json` | An operations alert; nothing is changed automatically |

## Running it by hand

```bash
DATABASE_URL=postgresql://<login>@<host>/<db> pnpm --filter @workspace/security-doctor run doctor
DATABASE_URL=… pnpm --filter @workspace/security-doctor run doctor --active --production   # production: inconclusive = warning
```

Keep the `run`: without it, pnpm runs its own built-in `pnpm doctor` (a check of pnpm's installation) instead of this
script. Put the flags straight after `doctor`, with no `--`: pnpm passes a `--` through, and the doctor refuses it.

The active probe (`--active`) counts each tenant's rows as the connecting login, so it needs a login that sees every
row (the migration login). It compares counts only; it never reads or prints a row.

| Exit code | Meaning |
|---|---|
| 0 | Healthy |
| 1 | A finding, or an inconclusive probe outside `--production` |
| 2 | Usage or connection error (bad flag, no `DATABASE_URL`, unreadable manifest) |

## Findings and their fixes

| Check | Finding | Why it matters | Fix |
|---|---|---|---|
| B.1 | `role X is a member of Y` | `SET ROLE Y` escapes every policy without any attribute on X | `REVOKE Y FROM X`. The application's roles belong to nothing (`roles.ts`) |
| B.2 | `table T is owned by X` | An owner can `DISABLE ROW LEVEL SECURITY` | `ALTER TABLE public."T" OWNER TO <the migration login>` |
| B.3 | `role X holds TRUNCATE on T` (or REFERENCES, TRIGGER, or a withheld privilege) | Row-level security never filters TRUNCATE; a withheld UPDATE/DELETE breaks an append-only trail | `pnpm --filter @workspace/api db:apply-security`: it resets `app_runtime`'s table privileges before granting, so a hand grant does not survive |
| B.4 | `table T has no t_tenant_boundary policy` (or it was changed: permissive, another role, another condition) | Without the boundary, one permissive rule that forgets its tenant check opens the table to every tenant | `db:apply-security` recreates it from the generated SQL |
| B.5 | `table T has no index whose first column is tenantId` | Every RLS check becomes a sequential scan: an outage under load | Add `@@index([tenantId, …])` to the model and generate a migration |
| B.6 | `role app_pooled_login is INHERIT` / `defaults to role …` / `is a member of […]` | A statement outside a transaction would run with the login's own privileges | See [connection pooling](connection-pooling.md#the-login-role-rule-keeps-row-level-security) |
| B.7 | `bound to one tenant, app_runtime sees N of another tenant's rows` | A real cross-tenant leak | Stop the release. Find the policy that admits it (`db:security-explain <Table>`); fix it in `prisma/security`, never by exempting the table |
| B.7 | `survives COMMIT/ROLLBACK` | A pooled connection would carry one request's tenant into the next | Something set the tenant with `is_local = false`; find it (`app.current_tenant_id` must always be transaction-local) |
| B.7 | inconclusive | Fewer than two tenants have rows in the table, so nothing was compared | Expected on a young deployment (a warning with `--production`). In CI it fails: seed the table in `e2e/support/two-tenant-fixture-tables.ts` |

## When it stops a release

Migrations stay applied (they are expand/contract, ADR 075), so fix forward: apply the fix above on the server,
rerun the doctor, then rerun the release.
