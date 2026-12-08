---
title: "ADR 106: Explicit DENY for Platform Direct Overrides"
description: A platform administrator can strip one permission from one person with a DENY override, and DENY wins over every allow that person has on the platform. Tenant authorization stays allow-only. Supersedes ADR 067's "no explicit DENY" for platform overrides only.
order: 256
author: Platform Team
category: Architecture decisions
date: 1796688000000
lastUpdated: 1796688000000
editedAt: 1796688000000
coverImage: /images/covers/adr/106-explicit-deny-for-platform-overrides.webp
tags:
  - adr
  - authorization
  - rbac
  - security
---

## ADR metadata

| Field | Value |
| --- | --- |
| Lifecycle | Accepted |
| Implementation | Implemented |
| Validity | Current |
| Supersedes | [ADR 067](067-unified-authorization-model.md) (in part) |
| Superseded by | — |
| Amends | — |
| Amended by | — |
| Last verified | 2026-12-08 |

## Status

Accepted (2026-12-08, the owner's answer Q-1, option c, in
[the ADR update plan](../documentation-overhaul/ADR-UPDATE-PLAN.md)). It records behaviour the code already has.
Nothing new is built by this ADR.

## Context

[ADR 067](067-unified-authorization-model.md) (2026-10-28) decided "There is no explicit DENY": a request is allowed
when a role, a grant, a share or ownership allows it, and refused otherwise. Its Phase 4 was to remove the DENY
columns.

Phase 4 removed Cedar, the JSON policies, `MANAGE` and role inheritance, but not `UserPermission.effect`. Platform
DENY overrides still work, and the owner's direction for this starter kit is that explicit DENY must be kept. The
two disagreed; the [ADR reconciliation](../documentation-overhaul/ADR-RECONCILIATION.md) recorded it as finding F-1.

What the code does today (verified 2026-12-08):

| Where | Behaviour |
| --- | --- |
| `UserPermission.effect` (`AclEffect`: `ALLOW`, `DENY`) | A platform direct override for one user and one permission, with an optional expiry |
| `AuthorizationCheckerService` | Merges the user's role permissions and direct ALLOW grants, then removes every live, unexpired DENY override |
| `PrismaPermissionHoldersReader` | "Who holds this permission" subtracts live DENY overrides too |
| Grant / revoke commands | Setting or lifting a DENY needs the same rights as granting: no self-change, the subset rule, and only a SuperAdmin changes a SuperAdmin. A DENY is audited and revokes the target's sessions |
| Sync of direct grants | Refuses to list a permission the user holds a DENY for; the DENY must be lifted explicitly |
| Tenant model (roles, grants, shares, ownership, RLS) | Allow-only. `ResourceAcl.effect` DENY rows are ignored, and the generated RLS functions count only `ALLOW` rows |
| Platform SuperAdmin | Outside a tenant, a SuperAdmin is allowed before overrides are read, so a DENY has no effect on a SuperAdmin |

## Decision

1. **Explicit DENY exists for platform direct overrides.** A live `DENY` row in `UserPermission` removes that
   permission from that user, whatever role or direct grant would allow it. DENY wins.
2. **It is managed like a grant**: same rights, same escalation checks, the same audit, and the target's sessions
   are revoked.
3. **The tenant model stays allow-only**, as ADR 067 decided. Adding DENY to tenants (roles, grants, shares and the
   RLS functions) would be a separate feature with its own ADR.
4. **ADR 067's Phase 4 no longer removes `UserPermission.effect`.** The rest of Phase 4 stands.
5. The backend stays authoritative. The frontend's CASL ability ([ADR 091](091-casl-frontend-ability.md)) is built
   from the session's capabilities, which are computed after DENY is applied, so a denied permission is absent
   there too.

## Alternatives

| Option | Why not |
| --- | --- |
| Finish ADR 067's Phase 4 and remove DENY | The owner wants explicit DENY kept. |
| DENY everywhere, including tenants | New security code across the API, RLS and CASL; a feature to plan on its own, not part of a documentation reconciliation. |

## Consequences

- There are two precedence rules on the platform side: allow paths add, and a DENY override removes. Tenant reasoning
  is unchanged.
- To keep the tenant model allow-only, the ignored `ResourceAcl.effect` column is still removed by Phase 4.
- Tests that cover DENY overrides stay. A change that drops DENY handling is a security regression, not a clean-up.
