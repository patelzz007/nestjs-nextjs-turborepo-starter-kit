---
title: "ADR 009: URL-Derived Tenant Resolution"
description: Architecture decision record for resolving organization context from URL slugs with server-side membership verification.
order: 104
author: Backend Team
category: Architecture decisions
date: 1772928000000
lastUpdated: 1772928000000
editedAt: 1795627860000
coverImage: /images/covers/adr/009-url-tenant-resolution.webp
tags:
  - adr
  - tenancy
  - routing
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
| 2026-12-08 | ADR Zero: the decision stands, but the names changed. `orgSlug` is now `tenantSlug`, and routes read `/tenants/:tenantSlug` (`apps/api/src/platform/infrastructure/tenancy/route-tenant.source.ts`). Old slugs live in `TenantSlugHistory`. |

**Status:** Accepted\
**Date:** 2026-09-13\
**Deciders:** Backend Team

## Context

Merchant tenancy previously used `X-Merchant-Org-Id` headers and cookie fallbacks. Client-provided tenant identifiers are untrusted and enable confused-deputy and enumeration attacks.

## Decision

### Merchant portal routing

- Canonical path: `/orgs/:orgSlug/...`
- Server resolves `orgSlug` → immutable `organizationId` via `Organization` + `OrganizationSlugHistory`.
- Membership, organization lifecycle state, and Cedar policies are evaluated before opening a tenant unit of work.
- Missing slug, unauthorized access, and suspended organizations return a **uniform not-found** response (no metadata leakage).

### Slug semantics

- Authorization authority is always `organizationId` (UUID).
- `slug` is a mutable unique alias; renames preserve history for safe redirects.
- Slugs are not reusable by other tenants while reserved in history.

### Tenant switch

On organization switch:

1. Resolve URL tenant and verify membership.
2. Rebuild policy attributes and session context.
3. Invalidate tenant-scoped client/server caches.
4. Refresh route state.

### API contract

- Legacy `X-Merchant-Org-Id` is deprecated; dual-read during migration only.
- Each HTTP request has exactly one organization context. No mixed-tenant batch operations on user-facing endpoints.

## Consequences

### Positive

- Tenant context is visible, bookmarkable, and auditable in URLs.
- Eliminates fallback-to-first-membership behavior.

### Negative

- Requires merchant app route restructuring and redirect map from legacy paths.

## References

- `apps/merchant/app/orgs/[orgSlug]/` — URL tenant routes
- `apps/api/src/modules/organization/services/organization-context.service.ts`
- ADR 008
