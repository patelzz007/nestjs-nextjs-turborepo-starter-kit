---
title: "ADR 098: A Restrictive Tenant Boundary on Every Tenant Table"
description: Every table with a tenant column gets a generated RESTRICTIVE policy that holds a bound session to its own tenant, whatever the table's permissive policies say. Member-only tables require a bound tenant; the mode is derived from each table's rules. Amends ADR 090.
order: 228
author: Platform Team
category: Architecture decisions
date: 1796256000000
lastUpdated: 1796256000000
editedAt: 1796256000000
coverImage: /images/covers/adr/098-restrictive-tenant-boundary.webp
tags:
  - adr
  - rls
  - security
  - multi-tenancy
---

## ADR metadata

| Field | Value |
| --- | --- |
| Lifecycle | Accepted |
| Implementation | Implemented |
| Validity | Current |
| Supersedes | — |
| Superseded by | — |
| Amends | [ADR 090](090-permission-level-tenant-rls.md) |
| Amended by | — |
| Last verified | 2026-12-08 |

## Status

Accepted and built (2026-12-03). Amends [ADR 090](090-permission-level-tenant-rls.md): the permissive policies it
describes are unchanged; a second, independent lock is added beside them.

## Context

PostgreSQL ORs a table's permissive policies together and ANDs its restrictive ones. Until now all of our policies
were permissive, and the tenant check lived inside each one (`"tenantId" = ANY (app_permitted_tenants(…))`). A single
future one-off rule that forgot that check would open its table to every tenant, and only the isolation sweep would
notice.

Making the sweep bite first (tenant isolation plan, part E) found two real holes:

| Table | What a session could do | Fixed by |
|---|---|---|
| `UserPermission`, `UserRole` | A person could write their **own** grant rows (`ownerOrSystem`), including moving a grant into another tenant | Owners now read only; every write is a system operation (every grant and revoke already ran as one) |
| `Notification` | A route bound to tenant A could file a notification under tenant B (`anyoneInsert`) | This ADR's boundary |

It also found that 42 of the 49 tenant tables had no tenant B row in the e2e fixture, so "no leak" was proven against
nothing on them. The fixture now writes a row per tenant in every tenant table, and the sweep fails on any table
without one.

## Decision

### 1. A generated boundary per tenant table

`prisma/security/tenant-boundaries.ts` lists every table with a `tenantId` column; a missing one does not compile. The
generator (`generator/tenant-boundary.ts`) writes, after the table's permissive policies:

```sql
CREATE POLICY webhook_endpoint_tenant_boundary ON public."WebhookEndpoint"
  AS RESTRICTIVE
  FOR ALL
  TO app_runtime
  USING      ((SELECT app_rls_bypass_on('WebhookEndpoint'))
              OR ((SELECT app_current_tenant_id()) IS NOT NULL AND "tenantId" = (SELECT app_current_tenant_id())))
  WITH CHECK (… the same …);
```

- `(SELECT …)` makes each call an InitPlan, evaluated once per statement ([ADR 093](093-per-statement-permission-checks.md)).
- The bypass branch keeps every system operation exactly as it was: the registry scope ([ADR 012](012-system-operations.md)) still decides which tables it reaches.
- It applies to `app_runtime` only. The dedicated roles (retention, erasure, the analytics consumer, backups) work
  across tenants by design and keep their own narrow policies.
- `Tenant` itself carries a boundary on its `id`.

### 2. The mode is derived from the table's own rules

| Mode | A row passes when | Chosen for |
|---|---|---|
| `bound` | bypass, or no tenant is bound, or its tenant is the bound one | Tables with a public, owner, customer or trigger path |
| `boundOrPlatform` | as `bound`, or the row has no tenant | The same, when `tenantId` is nullable (platform-wide rows) |
| `bindingRequired` | bypass, or a tenant is bound and it is the row's | Tables only members, API keys and system operations reach |
| `bindingRequiredOrPlatform` | as `bindingRequired`, or the row has no tenant | The same, when `tenantId` is nullable |

Every rule is classified once by who it can admit with no tenant bound (`UNBOUND_ADMISSION`, a `Record`, so a new
rule does not compile until it is classified). Nobody hand-picks 50 modes, and a new table gets the right one the day
it lands. An override (`{ mode, reason }`) or exemption (`{ exempt }`) must carry a written reason; there are none
today.

Result on 2026-12-03: 21 tables `bindingRequired`, 8 `bindingRequiredOrPlatform`, 12 `bound`, 9 `boundOrPlatform`.

### 3. Checked on the applied database

The API's boot proof (`runtime-role-proof.ts`) now refuses to start, and fails readiness, when a tenant table has no
restrictive boundary, or when any of the application's roles is a member of another role, owns an application table,
or holds `TRUNCATE`, `REFERENCES` or `TRIGGER`. The Go security doctor checks the same on a deployed database.

## Proof

| Check | Result |
|---|---|
| Generated SQL against the previous commit | +52 policies, 0 removed: the 50 boundaries and the two system-only grant writers |
| Isolation sweep (every tenant table, own and forged contexts, reads, writes, moves, inserts expecting SQLSTATE 42501 exactly) | Green |
| Mutation test: a planted `USING (true)` permissive policy on every tenant table | Nothing of tenant B reaches a session bound to A; with one boundary dropped, the planted policy does leak (the control) |
| Full API e2e suite with `bindingRequired` derived | Green |
| `db:security-benchmark` (100 000 sales) | Member under RLS: 47.8 ms count (ADR 093: 47 ms), 4.2 ms list page (5.0 ms), 5.6 ms rewards (5.5 ms): within 2 %, under the 10 % budget |

## Consequences

- A member must be on a tenant route to read member-only tables. A path the tests miss fails closed: an empty list,
  never another tenant's rows.
- A permissive rule written tomorrow cannot widen past the bound tenant.
- One more policy per tenant table; adding a table means one line in `tenant-boundaries.ts`
  ([adding a table](../technical/database/adding-a-table.md)).
- `Notification` stays open to any producer by design (a customer's claim notifies a tenant's staff); bound to a
  tenant, a producer can only file that tenant's notifications.
