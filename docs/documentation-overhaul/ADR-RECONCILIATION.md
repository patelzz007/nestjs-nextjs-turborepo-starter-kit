---
title: ADR reconciliation
description: Every architecture decision record checked against the code on 2026-12-08 — its decision, lifecycle status, implementation status, current validity, evidence, conflicts and the recommended action. Phase B of ADR Zero; nothing here changes an ADR.
order: 253
author: Platform Team
category: Engineering
date: 1796688000000
lastUpdated: 1796688000000
editedAt: 1796688000000
coverImage: /images/covers/documentation-overhaul/ADR-RECONCILIATION.webp
tags:
  - adr
  - architecture
  - audit
---

Phase B of "ADR Zero" (an extension of the documentation overhaul). **Read-only: no ADR was changed to produce this
report.** The proposed changes are in [ADR-UPDATE-PLAN.md](ADR-UPDATE-PLAN.md).

> **Outcome (2026-12-08):** the owner approved the plan and answered its questions. Each ADR's state after that
> answer is in its own ADR metadata table and in [the index](../adr/README.md), not in the matrix below, which records
> what was found before any change. Two corrections were made since this report: F-3's count is 17 contexts on the bus
> (16 was a counting error; the list always named 17), and ADR 042 was checked by hand (implemented; files moved).

## How the evidence was gathered

| Source | What it gives | Limits |
| --- | --- | --- |
| Each ADR's own status text | The recorded lifecycle and any "superseded / amended / built" notes | It is what the ADR claims, not proof |
| An automated probe over all 105 records | For each record: the code paths its Decision section names that exist, and how many code files contain each identifier it names (`git grep`, code only, docs excluded) | Bare file names and renamed paths read as "missing"; a found identifier proves the name exists, not that the behaviour matches |
| Targeted checks, by hand | The claims that decide a row: model names in `schema.prisma`, RLS session settings, DENY handling, tenant resolution, CASL construction, which contexts still use the command bus, every messaging technology's users, dependency manifests, files moved into `packages/*` or `prisma/security` | Covers the claims listed in the rows; not every sentence of every ADR |

Evidence words used in the matrix:

| Word | Meaning |
| --- | --- |
| **verified** | A targeted check confirmed the claim against the code (the row says what was checked) |
| **probe** | Only the automated probe supports it: the named paths or identifiers exist |
| **stale paths** | The decision holds, but files it names moved (usually into `packages/*` by ADR 099, or `prisma/rls` → `prisma/security` by ADR 089) |

Statuses follow the mission's three separate fields. **Lifecycle:** Proposed · Accepted · Rejected · Superseded ·
Deprecated. **Implementation:** Not implemented · Partially implemented · Implemented · Implementation diverged ·
Unverified · Not applicable. **Validity:** Current · Partially current · Historical · Conflicting · Unverified.

## Headline findings

| # | Finding | Evidence | Needs |
| --- | --- | --- | --- |
| F-1 | **Explicit DENY: the ADRs and the stated direction disagree.** ADR 067 (accepted 2026-10-28) decided "deny by default, four allow paths, **no explicit DENY**" (its Q7: "No; grants only add"; Rejected alternatives: "Explicit DENY"). The mission brief states the established direction is "explicit DENY semantics must be preserved". The code is in between: platform-level `UserPermission` DENY overrides still work (`AclEffect` enum in `schema.prisma`; `permission-holders-read.port.ts` subtracts live DENY overrides; grant/revoke/sync handlers manage them), kept only because ADR 067 lists that column as "not removed yet"; tenant-level DENY rows are ignored | `docs/adr/067-unified-authorization-model.md` lines 42, 103, 175, 416, 449; `apps/api/prisma/schema.prisma` `enum AclEffect`; `apps/api/src/contexts/authorization/application/ports/permission-holders-read.port.ts` | **Owner decision** (update plan Q-1) |
| F-2 | **The tenant was renamed and the ADRs were not.** ADRs 008, 009, 012, 013, 014 describe `Organization`, `OrganizationMembership`, `OrganizationLocation`, `MerchantOrg`, `orgSlug`, `app_organization_member_of`, `app.current_organization_id`. The code has `Tenant`, `Membership`, `Location`, `TenantMerchantProfile`, `/tenants/:tenantSlug`, `app_tenant_member_of`, `app.current_tenant_id` (0 code hits for the old names; `api-config.ts` rejects `DEFAULT_ORGANIZATION_ID` as "renamed to DEFAULT_TENANT_ID"). The decisions (the company is the tenant; locations are branches; the URL carries the tenant) still hold | `schema.prisma` model list; `apps/api/src/config/api-config.ts:29`; `apps/api/prisma/rls/02-functions.sql` | Revision notes, no new ADR |
| F-3 | **The command bus is two-thirds still there.** ADR 101 (no bus) is accepted; 17 of 23 contexts still register `@CommandHandler` / `@QueryHandler` (identity 54 files, tenancy 41, authorization 28, integrations-github 23, kanban 18, pos 15, rewards 14, webhooks 12, files 10, claims 9, operations 8, docs-publishing 6, notifications 4, referrals 4, reporting 4, tiers 2, payments 1). Off the bus: audit, catalog, feature-flags, privacy, reference-data, saved-views | `git grep -l "@CommandHandler\|@QueryHandler"` per context, tests excluded | Status only (Partially implemented) |
| F-4 | **One accepted ADR describes nothing that exists.** ADR 069 (in-house observability): `packages/observe`, `observe-web`, `observe-native` and the `observe:*` scripts do not exist; 0 of 7 named paths | probe; `ls packages` | **Owner decision**: still intended? (Q-3) |
| F-5 | **A major approved direction change has no ADR.** The NestJS → Go migration (approved 2026-11-21 in `docs/architecture/go-migration-plan.md`, a plan, not an ADR) was put on hold on 2026-12-07 (decision D1: "assume it isn't happening"). Neither the adoption nor the hold is an ADR | `docs/architecture/go-migration-plan.md` Status; `docs/architecture-simplification/PROPOSED-ARCHITECTURE.md` §7.1 | New ADR (plan N-1) |
| F-6 | **Messaging is not over-provisioned any more.** Each technology has one job and a real user: Kafka = analytics events (producer `packages/messaging/src/nest/kafka/kafka-producer.service.ts` fed by the outbox; consumer `apps/analytics-consumer/src/infrastructure/kafka.ts`); BullMQ = jobs (about 15 named queues: `email.send`, `push.send`, `broadcasts.*`, `outbox.publish`, retention and cleanup jobs); Redis = BullMQ's store plus signals and short-lived state (`authorization-invalidation.service.ts`, `redis-catalog-version.signal.ts`, `redis-in-app-signal.ts`, `login-verification.store.ts`, cache, rate limits); RabbitMQ = gone (ADR 103, 0 code hits). No responsibility is duplicated. No single ADR states this split | `git grep` of `@platformatic/kafka`, queue names and Redis clients | Overview page, no new ADR |
| F-7 | **Several "Accepted" ADRs are only partly built**, with no field saying so: 067 (Phase 4 legacy columns remain), 094 (per-version contract schemas not built), 097 (native kit has no `DataTable`), 099 (packages built in this repository; the separate repository is later), 100 (`@kit/apns` has no `effect` dependency; the other six vendor kits do), 101 (F-3), 102 (catalog only) | rows below | Implementation field on every ADR |
| F-8 | **Paths have drifted in about 25 ADRs** because code moved into `packages/*` (ADR 099), `prisma/rls` → `prisma/security` (ADR 089) or `src/modules` → `src/contexts` (ADR 058). The decisions hold; the file references are historical | probe + `git ls-files` for each cited name | Revision notes, not rewrites |
| F-9 | **One name in an ADR, and in a rule written from it, does not exist.** ADR 060 and `rules/21` name `EmailRequestPort`; the code has `EmailRequestRelayPort` (`apps/api/src/contexts/notifications/application/ports/email-request-relay.port.ts`) | `git grep` | Fix `rules/21` now; revision note in 060 |
| F-10 | **No duplicate numbers, no gaps.** 104 numbered records (001–104) plus one un-numbered record (`rabbitmq-placeholder.md`); every record has a status line (18 in the older `**Status:**` form, 87 under `## Status`). The phase 1 inventory said ADR 001 had no status line; that was wrong | `ls docs/adr` | Correct the inventory |
| F-11 | **Nothing reintroduces rejected technology.** No Drizzle, OpenFGA or Cedar dependency in any manifest; Drizzle is named nowhere in the ADRs or rules; OpenFGA only as an alternative ADR 026 rejected; Cedar removed by ADR 067 Phase 4 | `git grep` over manifests, ADRs and rules | None |

## Reconciliation matrix

"Recorded" is what the ADR says today; "Recommended" is this report's proposal. Rows are in number order.

| ADR | Original decision | Lifecycle: recorded → recommended | Implementation | Validity | Evidence | Conflict | Recommended action |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 001 | Permission-first RBAC: permissions, not role names, are checked | Accepted → Accepted | Implemented | Partially current | `Role`, `Permission`, `RolePermission`, `UserPermission` models (verified); 067 redesigned the role model on top of it | Superseded in part by 067 (roles per tenant, four allow paths) without saying so | Add "Superseded in part by 067" note |
| 002 | Explicit junction tables for RBAC relations | Accepted → Accepted | Implemented | Current | `UserRole`, `RolePermission`, `MembershipLocationScope` models (verified) | — | Add metadata only |
| 003 | The JWT carries identity only; permissions are read per request | Accepted → Accepted | Implemented | Current | probe: `UserResponse`, `SessionPermissionsResponse` used in 57 / 31 files | — | Metadata only |
| 004 | Authorization cache: in-memory per instance, Redis pub/sub for invalidation; `AUTHORIZATION_CACHE_BACKEND` | Accepted → Accepted | Implementation diverged | Partially current | `AuthorizationInvalidationService` exists (verified); `AUTHORIZATION_CACHE_BACKEND` has 0 code hits; ADR 072 line 132 replaced it with each cache's declared tier | 004 does not mention 072 | Note "Superseded in part by 072" |
| 005 | Telescope in-memory store with optional Postgres persistence | Superseded → **Deprecated** | Not applicable (removed) | Historical | No Telescope code or dependency (verified); no replacing ADR | "Superseded" names no successor | Change to Deprecated: removed, nothing replaced it |
| 006 | Module-level health indicators, messaging non-critical | Accepted → Accepted | Implemented | Current | `ModuleHealthIndicator`, `module-health-indicators.provider.ts` (verified); RabbitMQ indicator removed (note added 2026-12-08) | — | Metadata only |
| 007 | Tenancy mode and RLS bypass | Superseded → Superseded | Not applicable | Historical | Superseded by 062 (both files agree) | — | Metadata only |
| 008 | The organization is the canonical tenant boundary | Accepted → Accepted | Implementation diverged (naming) | Current (decision), stale names | F-2: `Tenant` replaces `Organization`; `OrganizationMembership`, `OrganizationLocation`, `MerchantOrg` have 0 code hits | Names | Revision note: renamed to `Tenant` / `Membership` / `Location` (cite `multi-tenancy-plan.md`) |
| 009 | The tenant comes from the URL | Accepted → Accepted | Implementation diverged (naming) | Current | F-2: `/tenants/:tenantSlug` (`platform/infrastructure/tenancy/route-tenant.source.ts`), `TenantSlugHistory`; `orgSlug` 0 hits | Names | Revision note |
| 010 | Transaction-local RLS contract (session settings set per transaction) | Accepted → Accepted | Implemented | Current | `withSystemOperation` 101 files, `app.current_user_id`, `app.current_tenant_id` (verified); `app.current_organization_id` renamed | Setting name | Revision note (setting renamed) |
| 011 | Cedar ABAC precedence and policy governance | Superseded → Superseded | Not applicable | Historical | Superseded by 067; no Cedar dependency (verified) | — | Metadata only |
| 012 | Allowlisted system operations | Accepted → Accepted | Implemented | Current | `withSystemOperation` 101 files, `app.system_operation` 23, `SystemOperationSchema` 5 (probe); SQL moved to `prisma/security` (089) | stale paths; `app_organization_member_of` → `app_tenant_member_of` | Revision note |
| 013 | Organization and location ownership; ALL_LOCATIONS / SELECTED scope | Accepted → Accepted | Implementation diverged (naming) | Current | `ALL_LOCATIONS` 133 files, `SELECTED` 143, `MembershipLocationScope` (verified); HQ vs branch scoping is this ADR | Names | Revision note |
| 014 | Org-scoped RewardHub | Accepted → Accepted | Implementation diverged (naming) | Current | F-2 names; `MerchantMember`, `MerchantInvite` remain as names | Names | Revision note |
| 015 | Transactional outbox and consumer inbox | Accepted (superseded in part by 060) → Accepted | Implemented | Current | `outbox_events`, `outbox.publish` queue, analytics inbox (verified F-6) | — | Metadata (Superseded in part by 060) |
| 016 | Standard error envelope, global exception filter | Accepted → Accepted | Implemented | Current | `ApiErrorResponseSchema` 44 files, `GlobalExceptionFilter` 17 (probe) | — | Metadata only |
| 017 | One typed request context, a separate RLS store | Accepted (superseded in part by 058) → Accepted | Implemented | Partially current | `RequestContextService` 99 files (probe); context moved to `platform/infrastructure/context/request-context.ts` | stale paths | Metadata + path note |
| 018 | Strict TypeScript flags everywhere; `as const` banned | Accepted → Accepted | Implemented | Current | `exactOptionalPropertyTypes` in `packages/config/tsconfig/base.json` (verified); `packages/eslint-config` gone (lint replaced by 063) | stale paths | Note "lint part superseded by 063" |
| 019 | TanStack Form is the form standard | Accepted → Accepted | Implemented | Current | `react-hook-form` removed (ADR's own note); probe | — | Metadata only |
| 020 | Payments as a provider-neutral port ("no real provider yet") | Accepted → Accepted | Implemented | Current, stale title | Billplz, CHIP, HitPay, fake adapters (`packages/billplz`, `chip`, `hitpay`) (verified) | Title says "no real provider yet" | Revision note on the title |
| 021 | One list-query grammar | Accepted → Accepted | Implemented | Current | `fetchListPage` 30 files, `buildListOrder` 30, `@ZodListQuery` 43 (probe) | — | Metadata only |
| 022 | Response contracts for every endpoint | Accepted → Accepted | Implemented | Current | decorators moved to `packages/http/src/validation/zod-response.decorators.ts`, client to `packages/api-client-kit/src/response-contract.ts` (verified) | stale paths | Path note |
| 023 | Client state as feature stores (Zustand) | Accepted → Accepted | Implemented | Current | `createFeatureStoreContext` 12 files (probe) | — | Metadata only |
| 024 | Confluent Kafka client | Accepted (client superseded by 088) → Accepted | Implementation diverged (client) | Partially current | `@platformatic/kafka` only (verified) | — | Metadata (Superseded in part by 088) |
| 025 | One global append-only HTTP audit log | Accepted → Accepted | Implemented | Current | `audit_logs`; redaction moved to `packages/audit/src/redaction.ts` (verified) | stale paths | Path note |
| 026 | One in-house authorization kernel behind one global guard | Accepted (superseded in part by 058) → Accepted | Implemented | Partially current | `AuthorizationKernelService` 5 files, `AuthorizationGuard` 24, `@RequirePermission` 72; `@Authorize` 0 (probe); 067 says it supersedes 026's authorization parts "once Phase 4 lands", and Phase 4 is partly done | 026 does not say 067 replaced its policy parts | Note "Superseded in part by 058 and 067" |
| 027 | Fastify HTTP adapter | Accepted → Accepted | Implemented | Current | `@nestjs/platform-fastify` (inventory) | — | Metadata only |
| 028 | Epoch-millisecond timestamps everywhere | Accepted → Accepted | Implemented | Current | `EpochMsSchema` 95 files (probe) | — | Metadata only |
| 029 | Mobile is a client type with body-delivered tokens | Accepted → Accepted | Implemented | Current | `X-Client-Type` 55 files (probe) | — | Metadata only |
| 030 | One platform-neutral design token source | Accepted → Accepted | Implemented | Current | `packages/tokens` (verified) | — | Metadata only |
| 031 | jest-expo for mobile tests | Accepted → Accepted | Implemented | Current | named paths 1/1 (probe) | — | Metadata only |
| 032 | Uniwind for mobile styling | Accepted → Accepted | Implemented | Current | named paths 1/1 (probe) | — | Metadata only |
| 033 | Minimum supported mobile version (forced upgrade) | Accepted → Accepted | Implemented | Current | `X-App-Version` 23 files, `MOBILE_MIN_SUPPORTED_VERSION` 18 (probe) | — | Metadata only |
| 034 | Immediate per-session revocation | Accepted → Accepted | Implemented | Current | ADR's own note; probe | — | Metadata only |
| 035 | Signup referrals | Accepted → Accepted | Implemented | Current | `referrerUserId` 54 files, `refereeUserId` 49 (probe) | — | Metadata only |
| 036 | Mobile floating tab bar, Reanimated, Lucide | Accepted → Accepted | Implemented | Current | named paths 6/6 under `apps/mobile` (probe) | — | Metadata only |
| 037 | The web's typefaces on mobile | Accepted (amended by 079) → Accepted | Implemented | Partially current | paths 2/2 (probe) | — | Metadata (Superseded in part by 079) |
| 038 | The mobile app drawer | Accepted (partly superseded by 046) → Accepted | Implemented | Partially current | paths 4/7 (probe) | — | Metadata (Superseded in part by 046) |
| 039 | The mobile auth layout | Accepted → Accepted | Implemented | Current | paths 3/4 (probe) | — | Metadata only |
| 040 | One brand mark from the token source | Accepted → Accepted | Implemented | Current | `BrandMark` 22 files (probe) | — | Metadata only |
| 041 | Mobile onboarding and screen transitions | Accepted → Accepted | Implemented | Current | paths 4/5 (probe) | — | Metadata only |
| 042 | Quick sign-in with demo accounts on mobile | Accepted → Accepted | Unverified | Unverified | both named files missing (probe); `QuickSignIn` 3 files exist | — | Verify by hand in phase D |
| 043 | Mobile launch screen and app icon | Accepted → Accepted | Implemented | Current | paths 4/8 (probe), `LaunchScreen` 4 files | — | Metadata only |
| 044 | Mobile motion, navigation theme, launch moment | Accepted (header parts replaced by 046) → Accepted | Implemented | Partially current | paths 2/3 (probe) | — | Metadata (Superseded in part by 046) |
| 045 | GitHub contributions: server token, allowlist, in-memory stale-on-failure cache | Accepted → Accepted | Implementation diverged (cache) | Partially current | ADR 072 lines 34, 130 moved GitHub's cache onto the cache module (`GithubResponseCache` in `@kit/github`) | 045 does not mention 072 | Note "Superseded in part by 072" |
| 046 | Mobile app shell and page header | Accepted → Accepted | Implemented | Current | paths 3/4 (probe) | — | Metadata only |
| 047 | Mobile action feedback through toasts | Accepted → Accepted | Implemented | Current | paths 2/2 (probe) | — | Metadata only |
| 048 | Mobile analytics screen (UI only, sample data) | Accepted → Accepted | Implemented | Current | paths 5/9 (probe) | — | Metadata only |
| 049 | One app shell for admin, web and merchant | Accepted → Accepted | Implemented | Current | `AppPanelShell` 14 files, `SidebarProvider` 28 (probe) | stale paths | Metadata only |
| 050 | The auth store starts from the server-rendered session | Accepted → Accepted | Implemented | Current | `loadServerSessionOutcome` 5 files, `createAuthStore` 3 (probe) | — | Metadata only |
| 051 | Every row change is recorded by the database | Accepted → Accepted | Implemented | Current | `data_change_capture`, `DataChangeLog` 69 files (probe) | stale paths | Path note |
| 052 | GitHub pull requests per admin token | Accepted → Accepted | Implemented | Current | `GITHUB_CREDENTIAL_ENCRYPTION_KEYS` 19 files (probe) | — | Metadata only |
| 053 | React Native UI kit (`packages/ui-native`) | Accepted → Accepted | Implemented | Current | paths 6/6 (probe) | — | Metadata only |
| 054 | In-house QR encoder | Accepted → Accepted | Implemented | Current | paths 3/3 (probe) | — | Metadata only |
| 055 | QR scanning on mobile through expo-camera, for the till | Accepted → Accepted | Implemented | Current | `QrScanner` 13 files (probe) | — | Metadata only |
| 056 | In-house PDF viewer | Accepted → Accepted | Implemented | Current | paths 3/3 (probe) | — | Metadata only |
| 057 | One image-resize geometry, carousel parity | Accepted → Accepted | Implemented | Current | paths 1/1 (probe) | — | Metadata only |
| 058 | DDD modular monolith, bounded contexts, zod in the domain | Accepted (point 1 amended by 102) → Accepted | Implemented | Partially current | 22 of 24 context folders have `public-api.ts` (verified); `ActorContext` 704 files | — | Metadata (Superseded in part by 102) |
| 059 | Selective CQRS; three event mechanisms | Accepted (point 1 superseded by 101) → Accepted | Implemented | Partially current | Events and outbox current (F-6); dispatch replaced by 101 | — | Metadata (Superseded in part by 101) |
| 060 | Durable email through the outbox | Accepted → Accepted | Implemented | Current, one stale name | `EmailRequestPort` 0 hits; the port is `EmailRequestRelayPort` (verified, F-9) | Name | Revision note; fix `rules/21` |
| 061 | Idempotent duplicates wait on a key lock, then replay | Accepted → Accepted | Implemented | Current | `IDEMPOTENCY_DUPLICATE_WAIT_MS` 5 files (probe) | — | Metadata only |
| 062 | Tenancy modes without bypasses | Accepted → Accepted | Implemented | Current | Single mode requires `DEFAULT_TENANT_ID` (`api-config.grouping.ts:42–49`); multi mode resolves from the route (`route-tenant.source.ts`); no fallback tenant in multi mode (verified) | — | Metadata only |
| 063 | Oxlint, Oxfmt, TypeScript 7, tsrs | Accepted → Accepted | Implemented | Current | `typescript` 7.0.2 (verified); paths 10/11 | — | Metadata only |
| 064 | Plain-text transaction log through BullMQ | Accepted → Accepted | Implemented | Current | paths 1/1, `TRANSACTION_LOG_DIR` 5 files (probe) | — | Metadata only |
| 065 | Nord as a third theme | Accepted → Accepted | Implemented | Current | `NORD_THEME` 4 files (probe) | — | Metadata only |
| 066 | nuqs as the URL-state engine | Accepted → Accepted | Implemented | Current | `useUrlState` 49 files (probe) | — | Metadata only |
| 067 | One authorization model: roles, grants, shares, ownership, RLS; **no explicit DENY** | Accepted (amended by 090) → Accepted | Partially implemented | **Conflicting** | Phases 1–3 built, Phase 4 partly (its own "Not removed yet" list); Cedar and `MANAGE` gone (verified); platform DENY overrides still active (F-1) | F-1: the stated direction keeps explicit DENY; 067 rejected it | **Owner decision Q-1**, then either a superseding ADR or finish Phase 4 |
| 068 | Platform operations console | Accepted → Accepted | Implemented | Current | paths 2/2 (probe); RabbitMQ probe removed (note added) | — | Metadata only |
| 069 | In-house application observability | Accepted ("not built") → Accepted or Deprecated | **Not implemented** | Unverified (intent) | 0 of 7 paths; no `packages/observe*` (verified) | — | **Owner decision Q-3** |
| 070 | Multi-channel notifications | Accepted → Accepted | Implemented | Current | `NotificationType` 25 files (probe) | — | Metadata only |
| 071 | Unified rate limiting | Accepted → Accepted | Implemented | Current | `rate-limit.decorator.ts` under `platform/presentation/http/security/throttling` (verified), `RATE_LIMIT_POLICY` 90 files | stale paths | Path note |
| 072 | Distributed cache: one typed, tenant-safe two-tier cache | Accepted → Accepted | Implemented | Current | `defineCache` 11 files (probe) | Overlaps 004 and 045 without them saying so | Link from 004, 045 |
| 073 | Broadcasts and tenant customers | Accepted → Accepted | Implemented | Current | `TenantCustomer` 77 files (probe) | — | Metadata only |
| 074 | A reward's free item and its till offer | Accepted → Accepted | Implemented | Current | `FREE_ITEM` 64 files (probe) | — | Metadata only |
| 075 | Platform deploys: pm2 on a Droplet via GitHub Actions | Accepted → Accepted | Implemented | Current | `packages/tooling/src/deploy/gate-cli.ts`, `release-cli.ts` (verified) | — | Metadata only |
| 076 | Internationalisation: typed label packs, four languages | Accepted → Accepted | Implemented | Partially current | `formatMessage` 22 files; the owner's later decision moved packs to one JSON per language (memory note 5.2) | Format detail | Verify the JSON move in phase D; note if diverged |
| 077 | Personal-data export and account erasure | Accepted → Accepted | Implemented | Current | probe | — | Metadata only |
| 078 | Migration governance; audit retention (Option E now, path to C) | Accepted → Accepted | Implemented (Option E) | Current | no partitioning in migrations (`pg_partman` 0, `PARTITION BY` 0), consistent with Option E; `AuditRetentionPort` 5 files | — | Metadata only |
| 079 | The mobile app's own visual system | Accepted → Accepted | Implemented | Current | paths 6/7 (probe) | — | Metadata only |
| 080 | Passkeys | Accepted → Accepted | Implemented | Current | `web-authn.port.ts` in identity (verified), `@simplewebauthn/server` | — | Metadata only |
| 081 | One receiver for inbound webhooks | Accepted → Accepted | Implemented | Current | `kept-headers.ts` in the webhooks context and `packages/webhook` (verified) | — | Metadata only |
| 082 | Outgoing webhooks for integrators | Accepted → Accepted | Implemented | Current | `WebhookDelivery` 87 files (probe) | stale paths (RLS SQL now generated) | Path note |
| 083 | Generated standard RLS policies | Accepted (one-offs part superseded by 089) → Accepted | Implemented | Partially current | `prisma/security/table-policies.ts` (verified); `prisma/rls/*.sql` paths historical | — | Metadata (Superseded in part by 089) |
| 084 | Docs written in a tool, synced to Git | Accepted (ownership superseded by 104) → Accepted | Implemented (optional mode) | Partially current | `pnpm docs:pull` (verified, built 2026-12-08) | — | Metadata (Superseded in part by 104) |
| 085 | Customer tiers | Accepted → Accepted | Implemented | Current | `EvaluateCustomerTier` 6 files (probe) | Its use-case shape follows 059 (bus) until tiers moves (101) | Metadata only |
| 086 | Feature flag revisions | Accepted → Accepted | Implemented | Current | probe | — | Metadata only |
| 087 | Feature flags v2 | Accepted → Accepted | Implemented | Current | `FEATURE_FLAG_REGISTRY` 7 files (probe) | — | Metadata only |
| 088 | Pure-JavaScript Kafka client | Accepted → Accepted | Implemented | Current | `@platformatic/kafka` in messaging and analytics-consumer (verified) | — | Metadata only |
| 089 | All security SQL generated from TypeScript | Accepted → Accepted | Implemented | Current | `apps/api/prisma/security/{table-policies,roles}.ts`, generator (verified) | — | Metadata only |
| 090 | Permission-level RLS on tenant tables | Accepted → Accepted | Implemented | Current | `app_has_permission` 10 files (probe) | — | Metadata only |
| 091 | CASL on the frontend as a projection of the API | Accepted (amended by 092) → Accepted | Implemented | Current | `defineSessionAbility(capabilities, namespace)` builds from the session's capabilities only, deny-all outside a provider (`packages/client/src/lib/contexts/authorization/index.tsx`, verified) | — | Metadata only |
| 092 | One verb per route; per-record decisions | Accepted → Accepted | Implemented | Current | `MerchantCapabilitySchema` 14 files (probe) | — | Metadata only |
| 093 | Permission checks once per statement | Accepted → Accepted | Implemented | Current | `packages/rls/src/policy/permission-check.ts` (verified) | — | Metadata only |
| 094 | Per-endpoint API versioning with inheritance | Accepted → Accepted | Partially implemented | Current | server and client pin built; per-version contract schemas, a v2 example and `410 Gone` not built (its "Not built yet" table) | — | Metadata |
| 095 | Shutdown finishes work, then closes connections | Accepted → Accepted | Implemented | Current | `InFlightWork` in `packages/core/src/application/in-flight-work.ts` (verified) | stale paths | Path note |
| 096 | A read through one read port is an application-service method | Superseded → Superseded | Not applicable | Historical | Superseded by 101 (both files agree) | — | Metadata only |
| 097 | One data table (`DataTable` + `Spreadsheet`) | Accepted → Accepted | Partially implemented | Current | web kit built; `packages/ui-native/src` has no table component (verified) | — | Metadata |
| 098 | Restrictive tenant boundary on every tenant table | Accepted → Accepted | Implemented | Current | `packages/rls/src/policy/tenant-boundary.ts`, `prisma/security/generator/tenant-boundary.ts` (verified) | — | Metadata only |
| 099 | Reusable API parts as public packages | Accepted → Accepted | Partially implemented | Current | many `@kit/*` packages exist (verified); split into their own repository is later by design | — | Metadata |
| 100 | Effect at the vendor edge | Accepted → Accepted | Partially implemented | Current | `effect` in billplz, chip, hitpay, resend, twilio, fcm; **not** in `@kit/apns` (verified) | apns is a vendor kit outside the decision | Metadata; owner: apns in scope? (Q-6) |
| 101 | Commands and queries are plain services | Accepted → Accepted | Partially implemented | Current | F-3: 6 of 23 contexts have no bus handlers | — | Metadata |
| 102 | A domain model only where there are invariants | Accepted → Accepted | Partially implemented | Current | catalog built, no generic base repository (verified); rule for new code | — | Metadata |
| 103 | RabbitMQ removed | Accepted → Accepted | Implemented | Current | `RABBITMQ` 0 code hits (verified) | — | Metadata only |
| 104 | Git owns the docs; Notion mirrors them | Accepted → Accepted | Implemented (not yet run live) | Current | `mirror-repo-docs.ts`, guard change (verified) | — | Metadata only |
| placeholder | RabbitMQ in Docker as a placeholder | Superseded → Superseded | Not applicable | Historical | Superseded by 103 | Un-numbered | Keep the file; index it as "RabbitMQ placeholder (un-numbered)" |

## Relationship map

```mermaid
flowchart TD
    A001[001 RBAC] --> A067[067 one authorization model]
    A011[011 Cedar] -->|superseded| A067
    A026[026 kernel] -->|in part| A067
    A067 -->|amended| A090[090 permission-level RLS]
    A090 --> A092[092 route verbs]
    A090 --> A093[093 per-statement checks]
    A090 -->|amended| A098[098 restrictive boundary]
    A091[091 CASL projection] --> A092
    A007[007 tenancy + bypass] -->|superseded| A062[062 tenancy modes]
    A008[008 org tenant] --> A062
    A058[058 DDD monolith] -->|point 1 amended| A102[102 domain model only for invariants]
    A059[059 selective CQRS] -->|point 1 superseded| A101[101 plain services]
    A096[096 single-port reads] -->|superseded| A101
    A015[015 outbox] -->|in part| A060[060 durable email]
    A024[024 Confluent Kafka] -->|client superseded| A088[088 Platformatic Kafka]
    A004[004 authz cache] -.->|in part, not recorded| A072[072 distributed cache]
    A045[045 GitHub cache] -.->|in part, not recorded| A072
    A083[083 generated RLS] -->|one-offs superseded| A089[089 all security SQL generated]
    A084[084 docs from Notion] -->|ownership superseded| A104[104 Git owns docs]
    RP[RabbitMQ placeholder] -->|superseded| A103[103 RabbitMQ removed]
    A037[037 mobile typefaces] -->|amended| A079[079 mobile visual system]
    A038[038 mobile drawer] -->|in part| A046[046 app shell]
    A044[044 mobile motion] -->|in part| A046
    A018[018 strict TS] -.->|lint part| A063[063 Oxlint]
```

Dashed arrows are relationships the older ADR does not record yet.

## Counts (verified only)

| # | Measure | Count | Which |
| --- | --- | ---: | --- |
| 1 | ADRs discovered | **105** | 001–104 and the un-numbered RabbitMQ placeholder |
| 2 | Recorded lifecycle "Superseded" (whole record) | 5 | 005, 007, 011, 096, placeholder |
| 3 | Recorded "superseded / amended in part" | 14 | 015, 017, 024, 026, 037, 038, 044, 058, 059, 067, 083, 084, 090, 091 |
| 4 | Partial supersessions **not** recorded in the older ADR | 5 | 001 (by 067), 004 (by 072), 018 (lint, by 063), 026 (by 067), 045 (by 072) |
| 5 | Deprecated (recommended) | 1 | 005 |
| 6 | Rejected / Proposed records | 0 / 0 | none exist |
| 7 | Not implemented | 1 | 069 |
| 8 | Partially implemented | 7 | 067, 094, 097, 099, 100, 101, 102 (104 is implemented but not yet run against Notion) |
| 9 | Implementation diverged (named things renamed or replaced) | 8 | 004, 008, 009, 013, 014, 024, 045, 060 |
| 10 | Stale file paths only (decision intact) | 12 rows marked | 012, 017, 018, 022, 025, 049, 051, 071, 082, 083, 095, plus path drift in most mobile ADRs (probe) |
| 11 | Conflicting with the stated direction | 1 | 067 (explicit DENY, F-1) |
| 12 | Unverified | 2 | 042 (implementation), 069 (intent) |
| 13 | Duplicate decisions (same subject in two records, not cross-linked) | 2 pairs | 004 ↔ 072, 045 ↔ 072 |
| 14 | Significant decisions with no ADR | 2 | Go migration adopted then put on hold (F-5); the messaging split is documented only across 015, 060, 088, 103 (F-6, overview page enough) |

## What this reconciliation did not verify

- Sentence-by-sentence claims inside long ADRs (035, 067, 069, 070, 071, 072, 073) beyond the checks named above.
- Mobile ADRs (036–048, 053–057, 079) beyond the probe: their named files under `apps/mobile` exist; behaviour was not
  run on a device.
- ADR 042's quick sign-in files (named paths missing; `QuickSignIn` exists elsewhere).
- ADR 076's label-pack format against the later "one JSON per language" decision.
- Who the deciders were for ADRs that do not name them: none are invented; the plan keeps "Deciders" only where the
  ADR records them.
