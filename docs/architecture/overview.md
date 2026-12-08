---
title: Architecture overview
description: "The system as it actually is on 2026-12-08: applications, backend contexts, frontend, database, authentication, authorization, multi-tenancy, messaging and infrastructure. Each claim is marked CURRENT, APPROVED, PLANNED or HISTORICAL and linked to its ADR."
order: 257
author: Platform Team
category: Architecture
date: 1796688000000
lastUpdated: 1796688000000
editedAt: 1796688000000
coverImage: /images/covers/architecture/overview.webp
tags:
  - architecture
  - adr
  - baseline
---

This is the baseline for "how the system works today". It is not a list of ADR summaries: it describes the code and
names the decision behind each part. Decisions themselves are in [the ADR index](../adr/README.md); the mechanics
(request lifecycle, API versioning, build) are in [the technical architecture page](../technical/architecture.md).

| Marker | Meaning |
| --- | --- |
| **CURRENT** | Implemented and checked against the code on 2026-12-08 |
| **APPROVED** | An accepted decision that is not fully built yet: new code follows it, old code is moving |
| **PLANNED** | Intended, but not an accepted decision: do not build from it |
| **HISTORICAL** | How it used to be; kept so old references make sense |

## 1. System structure

A Turborepo monorepo with pnpm workspaces. **CURRENT.**

| Application | What it does | Runs on |
| --- | --- | --- |
| `apps/api` | The one backend: every endpoint, authentication, authorization, Prisma, jobs, the outbox. NestJS 12 on Fastify ([ADR 027](../adr/027-fastify-http-adapter.md)) | Node, port 8080 |
| `apps/web` | Customer app | Next.js 16, port 3000 |
| `apps/admin` | Platform admin panel | Next.js 16, port 3001 |
| `apps/merchant` | Merchant (tenant) portal, under `/tenants/[tenantSlug]/…` | Next.js 16, port 3003 |
| `apps/mobile` | Customer and till app | Expo SDK 58 |
| `apps/docs` | This documentation site | TanStack Start, port 3002 |
| `apps/analytics-consumer` | Reads the analytics topic from Kafka into `AnalyticsEvent` through an idempotent inbox | Node |
| `apps/server-agent`, `apps/load-runner` | Host metrics for the operations console; k6 load tests ([ADR 068](../adr/068-platform-operations-console.md)) | Node |
| `apps/security-doctor` | Standalone security checker | Go |

Shared code lives in `packages/`. Contracts and UI are `@workspace/*` (`shared`: the Zod contract; `client`: the
typed API client and session; `ui` and `ui-native`: data-agnostic components). Reusable backend parts are
`@kit/*` packages built here first and published or split later ([ADR 099](../adr/099-reusable-api-parts-as-public-packages.md),
**APPROVED**: they exist in this repository, and the split into their own repository has not happened). Vendor kits
use Effect inside with Promise façades ([ADR 100](../adr/100-effect-at-the-vendor-edge.md), **APPROVED**: six kits
do; `@kit/apns` moves next).

**HISTORICAL:** replacing NestJS with Go was approved on 2026-11-21 and put on hold on 2026-12-07. NestJS stays the
backend ([ADR 105](../adr/105-nestjs-stays-the-backend-go-migration-on-hold.md)).

## 2. Backend

| Part | State |
| --- | --- |
| One deployable API made of 23 bounded contexts under `apps/api/src/contexts/`, each with a `public-api.ts` that other contexts call ([ADR 058](../adr/058-ddd-modular-monolith-bounded-contexts.md), [context map](context-map.md)) | **CURRENT** |
| Use cases are plain services called directly, with no command or query bus ([ADR 101](../adr/101-commands-and-queries-are-plain-services.md)) | **APPROVED**: 6 contexts have no bus handlers (audit, catalog, feature-flags, privacy, reference-data, saved-views); 17 still register `@CommandHandler` / `@QueryHandler` and move one at a time. New code uses services |
| A domain model only where there are invariants; plain CRUD is a service that calls Prisma inside the RLS transaction; no generic base repository ([ADR 102](../adr/102-domain-model-only-where-there-are-invariants.md)) | **APPROVED**: the catalog context is built this way and the generic repository engine is deleted; other contexts are not yet reviewed |
| Requests and responses validated with the Zod schemas in `@workspace/shared` (`@ZodBody`, `@ZodQuery`, `@ZodResponse`) ([ADR 022](../adr/022-response-contracts.md)); one error envelope ([ADR 016](../adr/016-standard-error-envelope.md)); one list grammar ([ADR 021](../adr/021-list-query-grammar.md)) | **CURRENT** |
| Per-endpoint API versioning (`/api/v1/…`, newer versions inherit) ([ADR 094](../adr/094-per-endpoint-api-versioning.md)) | **APPROVED**: server and client pin built; per-version contract schemas, a v2 example and `410 Gone` are not |
| Every state-changing request writes one append-only audit row ([ADR 025](../adr/025-global-http-audit-log.md)); every row change on captured tables is recorded by a database trigger ([ADR 051](../adr/051-database-change-audit-trail.md)) | **CURRENT** |
| Rate limiting through one port ([ADR 071](../adr/071-unified-rate-limiting.md)); one typed, tenant-safe cache ([ADR 072](../adr/072-distributed-cache.md)); idempotent duplicates wait and replay ([ADR 061](../adr/061-idempotent-duplicate-wait-and-replay.md)) | **CURRENT** |
| Shutdown finishes work in progress before closing connections ([ADR 095](../adr/095-shutdown-finishes-work-before-closing-connections.md)) | **CURRENT** |
| Timestamps are epoch milliseconds everywhere ([ADR 028](../adr/028-epoch-millisecond-timestamps.md)) | **CURRENT** |

## 3. API communication

**CURRENT.** Clients call the API over HTTPS with JSON. The browser apps hold their session in httpOnly cookies,
one pair per app (`X-Client-Type: web | admin | merchant`), so signing in to one app never signs in to another. The
mobile app is its own client type and receives tokens in the response body
([ADR 029](../adr/029-mobile-client-body-token-transport.md)). A POS till uses an API key. Files are uploaded and
downloaded directly to and from object storage with short-lived signed URLs; they never pass through the API.
Inbound webhooks arrive at one receiver ([ADR 081](../adr/081-inbound-webhook-receiver.md)); outgoing webhooks are
signed and retried ([ADR 082](../adr/082-outgoing-webhooks.md)).

## 4. Frontend

**CURRENT.**

| Concern | How |
| --- | --- |
| Rendering | Next.js App Router; smart components own data, `@workspace/ui` components only render props |
| Server data | TanStack Query through `@workspace/client` |
| Forms | TanStack Form with the shared Zod schemas ([ADR 019](../adr/019-tanstack-form-standard.md)) |
| Client state | Zustand feature stores ([ADR 023](../adr/023-client-state-feature-stores.md)) |
| URL state | nuqs behind `useUrlState` ([ADR 066](../adr/066-nuqs-url-state-engine.md)) |
| Session | The auth store starts from the session the server rendered for ([ADR 050](../adr/050-server-rendered-session.md)) |
| Permissions in the UI | CASL, built only from the capabilities the API returned; it hides and disables UI and never decides ([ADR 091](../adr/091-casl-frontend-ability.md), [ADR 092](../adr/092-route-verbs-and-per-record-decisions.md)) |
| Tables | One `DataTable` and `Spreadsheet` on the web ([ADR 097](../adr/097-one-data-table.md)); **APPROVED** for mobile, not built there |
| Languages | English, Malay, Mandarin and Tamil, one JSON file per language per surface ([ADR 076](../adr/076-internationalisation.md)) |
| Design | One token source for web and mobile ([ADR 030](../adr/030-shared-design-token-source.md)); the mobile app has its own visual layer ([ADR 079](../adr/079-mobile-visual-system.md)) |

## 5. Database

**CURRENT.** PostgreSQL 18 through Prisma 7, with one `schema.prisma`. Migrations are generated; hand-written SQL is
reviewed and used only for what Prisma cannot express ([ADR 078](../adr/078-migration-governance-and-audit-retention.md)).
All security SQL (row-level security policies, roles, grants, triggers, functions) is declared in TypeScript under
`apps/api/prisma/security/` and generated into `apps/api/prisma/rls/`, which is never edited by hand
([ADR 089](../adr/089-generated-security-sql.md)). Business records are soft-deleted. There is no second ORM and no
Drizzle.

## 6. Authentication

**CURRENT.** Passwords, passkeys ([ADR 080](../adr/080-passkeys.md)), multi-factor authentication, magic links and
social sign-in, each through a `@kit/*` package. Access tokens carry identity only, never permissions
([ADR 003](../adr/003-jwt-identity-only.md)), and a session id, so one session can be revoked at once
([ADR 034](../adr/034-immediate-per-session-revocation.md)). The mobile app enforces a minimum supported version
([ADR 033](../adr/033-mobile-forced-upgrade.md)).

## 7. Authorization

The backend is authoritative. Three independent layers decide, and each must allow:

| Layer | What it does | State |
| --- | --- | --- |
| API kernel | One global guard and `@RequirePermission` per route, then `AccessControlService`: **deny by default**, allowed only by a role, a grant, a share or ownership ([ADR 026](../adr/026-kernel-first-authorization.md), [ADR 067](../adr/067-unified-authorization-model.md)) | **CURRENT** |
| Explicit DENY | On the platform, a live `DENY` override removes one permission from one person, whatever allows it; it wins. Tenants stay allow-only ([ADR 106](../adr/106-explicit-deny-for-platform-overrides.md)) | **CURRENT** |
| PostgreSQL RLS | Each tenant table checks the catalogue permission in the database ([ADR 090](../adr/090-permission-level-tenant-rls.md), once per statement: [ADR 093](../adr/093-per-statement-permission-checks.md)), behind a restrictive policy that holds a session to its own tenant whatever else allows ([ADR 098](../adr/098-restrictive-tenant-boundary.md)). It is a boundary of its own, not a copy of the API's checks | **CURRENT** |
| Frontend | CASL mirrors the capabilities the API computed (after DENY); it is never a second policy engine ([ADR 091](../adr/091-casl-frontend-ability.md)) | **CURRENT** |

**APPROVED:** ADR 067's Phase 4 clean-up is unfinished: `Membership.role`, the legacy `ResourceAcl` columns, the
`OWN` / `RESOURCE` scopes, `MembershipLocationScope.roleId` and the Location Manager / Location Staff roles remain.
**HISTORICAL:** Cedar policies and the JSON condition engine ([ADR 011](../adr/011-cedar-precedence.md)) were removed.
There is no OpenFGA and no Cedar.

## 8. Multi-tenancy

**CURRENT.** A tenant is a company; its locations are its branches or stores. People belong to a tenant through a
`Membership`, with either all stores or selected stores (`MembershipLocationScope`)
([ADR 008](../adr/008-canonical-organization-tenant.md), [ADR 013](../adr/013-organization-location-ownership.md);
both predate the rename from "organization" to "tenant").

| Mode | How the tenant is found |
| --- | --- |
| Multi-tenant (`TENANCY_ENABLED=true`) | Only from the route, `/tenants/:tenantSlug` ([ADR 009](../adr/009-url-tenant-resolution.md)), or the caller's credential. **There is no fallback tenant** |
| Single-tenant (`TENANCY_ENABLED=false`) | `DEFAULT_TENANT_ID`, which is required in this mode |

Every query runs in a transaction whose settings name the user, the tenant (`app.current_tenant_id`) and the store
scope ([ADR 010](../adr/010-rls-transaction-contract.md)). There is no RLS bypass for staff or SuperAdmins
([ADR 062](../adr/062-tenancy-modes-and-isolation.md)); work that must cross tenants is an allow-listed system
operation ([ADR 012](../adr/012-system-operations.md)). Details: [the multi-tenancy plan](multi-tenancy-plan.md).

## 9. Messaging and jobs

**CURRENT.** Each technology has one job; none overlaps another.

| Technology | Responsibility | ADR |
| --- | --- | --- |
| Transactional outbox | Events and email requests are written in the business transaction, then dispatched | [015](../adr/015-transactional-outbox-and-inbox.md), [060](../adr/060-durable-email-through-outbox.md) |
| Kafka (`@platformatic/kafka`) | Analytics events only: outbox → topic → `apps/analytics-consumer` | [088](../adr/088-platformatic-kafka-client.md) |
| BullMQ on Redis | Background jobs: email, notifications, the outbox dispatch, the transaction log and the other job queues | [060](../adr/060-durable-email-through-outbox.md), [064](../adr/064-plain-text-transaction-log.md) |
| Redis | BullMQ's store, caches, rate limits and short-lived signals | [071](../adr/071-unified-rate-limiting.md), [072](../adr/072-distributed-cache.md) |
| In-process events | Reactions inside one transaction or right after commit | [059](../adr/059-selective-cqrs-and-event-mechanisms.md) |

**HISTORICAL:** RabbitMQ was a placeholder and was removed ([ADR 103](../adr/103-rabbitmq-removed.md)). The Confluent
Kafka client was replaced ([ADR 024](../adr/024-confluent-kafka-client.md) → 088).

## 10. Infrastructure

**CURRENT.** In production, the API, web, admin and merchant apps run under pm2 on a DigitalOcean Droplet, with
PostgreSQL, Redis and Kafka in Docker (`infra/droplet/`). After CI passes on `main`, GitHub Actions triggers a gated
release that migrates, switches atomically, checks health and rolls back on failure
([ADR 075](../adr/075-platform-deploys.md)). Object storage is local, S3 (with `infra/aws` for buckets and CloudFront)
or Firebase. Locally, `compose.yml` runs Redis, Kafka and Mailpit. Health checks are per module; messaging is
non-critical ([ADR 006](../adr/006-module-health-indicators.md)). **HISTORICAL:** an in-house observability platform
([ADR 069](../adr/069-in-house-application-observability.md)) was accepted, never built and withdrawn on 2026-12-08.

## 11. Constraints every change follows

- The rules in `rules/` (start with `rules/00-non-negotiables.md`) and the ADRs marked current in the index.
- Server-side authorization is authoritative; RLS stays an independent boundary; never add a fallback tenant.
- Explicit DENY on platform overrides is preserved ([ADR 106](../adr/106-explicit-deny-for-platform-overrides.md)).
- Prisma and PostgreSQL stay; no other ORM.
- No command bus in new code ([ADR 101](../adr/101-commands-and-queries-are-plain-services.md)); no generic base
  repository ([ADR 102](../adr/102-domain-model-only-where-there-are-invariants.md)).
- Git owns the docs; Notion is a mirror ([ADR 104](../adr/104-git-owns-the-docs-notion-mirrors-them.md)).
- When an approved architecture change lands, update its ADR's metadata, the index and this page in the same pull
  request (`rules/14-documentation.md`, "ADR maintenance").

## 12. Planned, not decided

Nothing here is approved; do not build from it. See [the index's pending decisions](../adr/README.md#pending-decisions):
a managed KMS for tenant keys, a malware scanner, and approximate locations for device sessions.
