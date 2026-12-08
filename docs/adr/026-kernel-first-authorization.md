---
title: "ADR 026: One In-House Authorization Kernel Behind One Global Guard"
description: Every authorization decision goes through AuthorizationKernelService, called by the single global AuthorizationGuard or by services; no second engine, no feature flag between old and new paths, no manual checks in controllers, and no third-party policy engine for the platform kernel.
order: 121
author: Platform Team
category: Architecture decisions
date: 1791072000000
lastUpdated: 1791072000000
editedAt: 1795627920000
coverImage: /images/covers/adr/026-kernel-first-authorization.webp
tags:
  - adr
  - authorization
  - rbac
  - acl
  - abac
  - kernel
---

## ADR metadata

| Field | Value |
| --- | --- |
| Lifecycle | Accepted |
| Implementation | Implemented |
| Validity | Partially current |
| Supersedes | — |
| Superseded by | [ADR 058](058-ddd-modular-monolith-bounded-contexts.md) (in part), [ADR 067](067-unified-authorization-model.md) (in part) |
| Amends | — |
| Amended by | — |
| Last verified | 2026-12-08 |

## Revision history

| Date | Change |
| --- | --- |
| 2026-12-08 | ADR Zero: also superseded in part by ADR 067. Its policy parts (Cedar for tenant policies) were replaced by one model with four allow paths. The kernel, the global guard and `@RequirePermission` still stand. |

## Status

Accepted (2026-10-01). Superseded in part by ADR 058 — resource checks move to handlers through `AuthorizationPort`; the guard stays the coarse filter. Current design: [Backend: the Authorization Kernel](../technical/authorization/backend.md).\
Refines [ADR 001](001-permission-first-rbac.md); tenant policies stay with Cedar ([ADR 011](011-cedar-precedence.md)).

## Context

The permission-first RBAC of ADR 001 answered "does this user hold `ACTION:RESOURCE`?" but not\
*where* (organization, store, location, own record), *which record* (ACL exceptions, ownership) or\
*under what conditions* (ABAC). A kernel that answered those questions was added next to it, and for\
a while the two ran side by side:

- `AuthorizationGuard` chose between the kernel and the legacy `AuthorizationCheckerService` with a\
`useKernel` flag, so the same route could be decided by different rules;
- controllers carried a decorator **and** a manual `KernelIntegrationHelper` call for the same\
check, and nobody could say which one was the truth;
- services mixed the checker, the kernel and the helper.

## Decision

1. **One decision engine.** `AuthorizationKernelService` (`modules/authorization/kernel/`) is the only\
code that decides allow / deny, with one fixed precedence: SuperAdmin → validation → tenant\
verification → explicit DENY (override, ACL) → explicit ACL ALLOW → scoped grants → policies →\
default deny.
2. **One entry point per kind of check.** The global `AuthorizationGuard` enforces every decorator\
(`@RequirePermission`, `@RequireAll/AnyPermissions`, `@RequireAll/AnyRole`, `@Authorize`) through\
the kernel; services call `kernel.authorize()` / `filter()` when the decision needs data the route\
does not have. The legacy flag and `KernelIntegrationHelper` are deleted; no controller re-checks\
what its decorator declared.
3. **Built in-house, not installed.** The kernel borrows ideas from CASL, Oso, Cerbos and OpenFGA but\
installs none of them for platform RBAC: the rules must share the zod vocabulary in\
`packages/shared`, run inside the request's transaction and RLS context, and stay auditable row by\
row.
4. **Policies are data, never code.** Conditions use a zod-validated JSON rule language\
(`PolicyConditionsSchema`); no `eval`, no stored JavaScript or SQL.
5. **RLS policies are generic.** PostgreSQL policies use user, organization, store and location —\
never role names — so creating or changing a role never needs a migration.
6. **`AuthorizationCheckerService`** **stays for the session payload only** (`/auth/me`,\
`/auth/permissions`, the admin "check" endpoint), never for a security decision\
([RBAC internals](../technical/authorization/backend.md)).

## Alternatives considered

- **Keep both paths behind a flag** — rejected: two sources of truth, and every bug fix had to be\
made twice.
- **Adopt a hosted or embedded policy engine (Cerbos, Oso, OpenFGA) for everything** — rejected for\
the platform kernel: a second schema language beside zod, a network or sidecar hop on every request,\
and decisions outside the RLS transaction. Cedar is used where it pays off — tenant-authored\
merchant policies that may only narrow the role table (ADR 011).
- **Imperative checks in controllers** — rejected: undeclared authorization cannot be reviewed or\
listed per endpoint (`rules/10`).

## Consequences

- One place to read, test and audit every decision; `explain()` shows the exact step that decided.
- Adding a scope, an owner type or a policy operator is a kernel change with kernel tests, not a\
search through controllers.
- The kernel is code this repository maintains — its precedence, filters and audits are covered by\
unit and e2e tests ([Testing authorization](../technical/authorization/recipes.md)).
- Adding another authorization engine is a rule violation\
([dos and don'ts](../technical/authorization/recipes.md)).
