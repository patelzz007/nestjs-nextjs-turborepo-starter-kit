---
title: "ADR 008: Canonical Organization Tenant Boundary"
description: Architecture decision record for Organization as the canonical multi-tenant boundary with global identity and per-organization membership.
order: 138
author: Backend Team
category: Architecture decisions
date: 1772928000000
lastUpdated: 1772928000000
editedAt: 1795627860000
coverImage: /images/covers/adr/008-canonical-organization-tenant.webp
tags:
  - adr
  - tenancy
  - organization
  - security
---

## ADR metadata

| Field | Value |
| --- | --- |
| Lifecycle | Accepted |
| Implementation | Implementation diverged |
| Validity | Current |
| Supersedes | — |
| Superseded by | — |
| Amends | — |
| Amended by | — |
| Last verified | 2026-12-08 |

## Revision history

| Date | Change |
| --- | --- |
| 2026-12-08 | ADR Zero: the decision stands, but the names changed. `Organization` is now `Tenant`, `OrganizationMembership` is `Membership`, `OrganizationLocation` is `Location`, and `MerchantOrg` is `Tenant` plus `TenantMerchantProfile`. The old names have no code hits; see [the multi-tenancy plan](../architecture/multi-tenancy-plan.md). |

**Status:** Accepted\
**Date:** 2026-09-13\
**Deciders:** Backend Team

## Context

The repository previously had two parallel tenancy concepts:

1. Generic organization scaffolding (`TENANCY_ENABLED`, `x-organization-id`, `app.current_organization_id`) without an `Organization` table.
2. Merchant-org tenancy (`MerchantOrg`, `MerchantMember`, `app_merchant_member_of`) as the only live business isolation.

Production multi-tenancy requires one canonical tenant boundary, global user identity, and organization-scoped authorization and data.

## Decision

Adopt **Organization** as the canonical tenant:

- A global `User` may belong to many organizations through `OrganizationMembership`.
- Each organization owns one or more `OrganizationLocation` records.
- Merchant-specific profile data attaches to the organization (via `OrganizationMerchantProfile` and legacy `MerchantOrg.organizationId`).
- Authorization and RLS use immutable `organizationId` (UUID). URL slugs are mutable aliases resolved server-side.
- Consumer web (`apps/web`) remains user-scoped. Platform admin (`apps/admin`) remains global. Merchant portal (`apps/merchant`) operates inside organization context.

### Migration rule

Existing `MerchantOrg` rows map **one-to-one** to `Organization` + initial `OrganizationLocation`. No inferred merges by owner or domain.

## Consequences

### Positive

- Single tenancy vocabulary across API, database, caches, jobs, and UI.
- Global identity with per-organization roles and attributes.
- Clear path from pilot (≤100 tenants) to future placement directory and dedicated tiers.

### Negative

- Transitional dual paths (`merchantOrgId` headers vs URL org slug) until cutover completes.
- Every tenant-owned table must carry `organizationId` and composite constraints.

### Mitigations

- Expand → backfill → contract migration with reconciliation gates.
- Uniform not-found for missing/unauthorized organization slugs.
- Document pilot infrastructure limits separately from future scale targets.

## References

- `apps/api/prisma/schema.prisma` — Organization models
- `packages/shared/src/schemas/domain/organization/organization.ts` — shared contracts
- [Data classification inventory](../technical/security/data-classification.md)
- [Threat model](../technical/security/threat-model.md)
