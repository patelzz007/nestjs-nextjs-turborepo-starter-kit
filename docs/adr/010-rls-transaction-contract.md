---
title: "ADR 010: Transaction-Local RLS Contract"
description: Architecture decision record for fail-closed tenant units of work with transaction-local PostgreSQL session context.
order: 105
author: Backend Team
category: Architecture decisions
date: 1772928000000
lastUpdated: 1772928000000
editedAt: 1795627860000
coverImage: /images/covers/adr/010-rls-transaction-contract.webp
tags:
  - adr
  - rls
  - postgres
  - security
---

## ADR metadata

| Field | Value |
| --- | --- |
| Lifecycle | Accepted |
| Implementation | Implemented |
| Validity | Current |
| Supersedes | — |
| Superseded by | — |
| Amends | — |
| Amended by | — |
| Last verified | 2026-12-08 |

## Revision history

| Date | Change |
| --- | --- |
| 2026-12-08 | ADR Zero: the session setting `app.current_organization_id` is now `app.current_tenant_id`. The contract (settings are set per transaction) is unchanged. |

**Status:** Accepted\
**Date:** 2026-09-13\
**Deciders:** Backend Team

## Context

The prior implementation set RLS session variables on **pool checkout** (`RlsPool`). Missing AsyncLocalStorage context defaulted to `bypass: true`, which is unsafe for production multi-tenancy.

## Decision

### Tenant unit of work

All tenant-scoped database access runs inside `withTenantTransaction` (or `withSystemOperation` for allowlisted bypass):

1. Begin PostgreSQL transaction.
2. `SET LOCAL ROLE app_runtime` (or a narrower worker role).
3. Set transaction-local settings: `app.current_user_id`, `app.current_organization_id`, `app.rls_bypass`, `app.system_operation`, `app.actor_purpose`.
4. Execute repository work on a scoped client.
5. Commit or rollback.

### Fail-closed default

- Missing tenant context **rejects** database access.
- `@RlsBypass()` and implicit bypass on missing `request.user` are removed for tenant paths.
- System bypass requires an allowlisted operation name, reason code, and audit event.

### Database roles

| Role | Purpose |
| --- | --- |
| Migration owner | DDL, policy changes |
| `app_runtime` | HTTP tenant requests (`NOBYPASSRLS`, `FORCE RLS`) |
| `app_enumerator` | Cross-tenant schedule fan-out metadata only |
| `app_worker` | Tenant-scoped job execution |

### Composite constraints

Tenant-owned foreign keys include `organizationId` in parent and child keys to prevent cross-tenant references even if application code has bugs.

## Consequences

### Positive

- Eliminates connection-pool context bleed.
- RLS enforcement is testable per transaction.

### Negative

- Repositories must accept scoped clients; migration touches many services.

## References

- `apps/api/src/prisma/tenant-transaction.service.ts`
- `apps/api/prisma/rls/10-policies.sql`
- ADR 007 (superseded bypass defaults for tenant paths)
