---
title: Architecture decision records
description: "The one index of every architecture decision: its lifecycle, how far it is built and whether it still describes the system. ADRs are history: superseded and deprecated ones stay, marked and linked forward."
order: 95
author: Platform Team
category: Architecture decisions
date: 1791072000000
lastUpdated: 1796688000000
editedAt: 1796688000000
coverImage: /images/covers/adr/README.webp
tags:
  - adr
  - architecture
  - decisions
---

This page is the **only** index of architecture decisions. Each record states the context, the decision, the
alternatives and the consequences, and starts with an **ADR metadata** table. The rules for writing and keeping
them are in `rules/14-documentation.md` ("ADR maintenance"). The system as it is today, with each part linked to
its decisions, is in [the architecture overview](../architecture/overview.md).

A test (`apps/docs/src/lib/__tests__/adr-records.test.ts`) checks every record against this page: each ADR is listed
once, its lifecycle, implementation and validity match its own metadata table, and every "Superseded by" or "Amended
by" has the matching "Supersedes" or "Amends" in the other record.

## Numbering

- Three digits, in order, never reused. The next free number is **107**.
- A number is taken when the file is created, even if the decision is then rejected.
- The RabbitMQ placeholder predates numbering and stays un-numbered; renumbering it would break links.

## The three fields

**Lifecycle**: where the decision stands.

| Value | Meaning |
| --- | --- |
| Proposed | Written and under discussion. Not to be built from. |
| Accepted | Approved by the owner. The current decision unless the validity says otherwise. |
| Rejected | Considered and turned down; kept so it is not proposed again without new facts. |
| Superseded | Replaced by a later ADR, which "Superseded by" names. |
| Deprecated | No longer intended, and nothing replaced it. |

**Implementation**: how far the code follows it.

| Value | Meaning |
| --- | --- |
| Not implemented | Nothing of it is in the code. |
| Partially implemented | Some of it is built; the record's revision history says what remains. |
| Implemented | Built as decided. |
| Implementation diverged | Built, but names or mechanisms in the code differ from the text; the revision history says how. |
| Unverified | Not checked against the code. |
| Not applicable | Nothing to build (a superseded, deprecated or rejected record). |

**Validity**: whether a reader can rely on the text today. It differs from the lifecycle: an Accepted ADR can be
partially current because a later ADR replaced part of it.

| Value | Meaning |
| --- | --- |
| Current | The text describes the system (allowing for renames noted in its revision history). |
| Partially current | Parts were superseded or amended; follow the links. |
| Historical | Kept for the record only. Do not build from it. |
| Conflicting | Disagrees with the code or the owner's direction, and the conflict is not yet settled. |
| Unverified | Not yet checked. |

## How to propose, supersede and update

1. **Propose:** copy the shape of a recent ADR (front matter, ADR metadata, Status, Context, Decision,
   Alternatives, Consequences), take the next number, set the lifecycle to **Proposed**, and add a row below.
2. **Accept or reject:** only the owner decides. Agents never set **Accepted** themselves; they record the owner's
   decision with its date.
3. **Supersede or amend:** the new ADR lists the old one under "Supersedes" or "Amends" (add "(in part)" when only
   part is replaced). The old ADR gets the reverse link in its metadata and a dated row in its "Revision history".
   Its original text is never rewritten.
4. **Code changed:** update the implementation field and add a revision-history row in the same pull request.
5. **Never delete an ADR.** A decision that is no longer wanted is marked Deprecated, Superseded or Rejected.

## Views

**Current accepted decisions:** every row below with lifecycle Accepted and validity Current or Partially current.

| View | ADRs |
| --- | --- |
| Proposed | none |
| Rejected | none |
| Superseded | [007](007-tenancy-and-rls-bypass.md), [011](011-cedar-precedence.md), [096](096-single-port-reads-are-application-services.md), [RabbitMQ placeholder](rabbitmq-placeholder.md) |
| Deprecated | [005](005-telescope-in-memory-store.md), [069](069-in-house-application-observability.md) |
| Not fully built | [067](067-unified-authorization-model.md), [094](094-per-endpoint-api-versioning.md), [097](097-one-data-table.md), [099](099-reusable-api-parts-as-public-packages.md), [100](100-effect-at-the-vendor-edge.md), [101](101-commands-and-queries-are-plain-services.md), [102](102-domain-model-only-where-there-are-invariants.md) |
| Implementation diverged | [004](004-authorization-caching.md), [008](008-canonical-organization-tenant.md), [009](009-url-tenant-resolution.md), [013](013-organization-location-ownership.md), [014](014-org-scoped-rewardhub.md), [024](024-confluent-kafka-client.md), [045](045-github-contributions-integration.md) |
| Conflicting or unverified | none (last checked 2026-12-08) |

## Every decision

| ADR | Decision | Lifecycle | Implementation | Validity |
| --- | --- | --- | --- | --- |
| [001](001-permission-first-rbac.md) | Permission-first RBAC: code checks permissions, not role names | Accepted | Implemented | Partially current |
| [002](002-explicit-junction-tables.md) | Explicit junction tables for RBAC relations | Accepted | Implemented | Current |
| [003](003-jwt-identity-only.md) | JWTs carry identity only; permissions are read per request | Accepted | Implemented | Current |
| [004](004-authorization-caching.md) | Authorization caching: memory plus Redis invalidation | Accepted | Implementation diverged | Partially current |
| [005](005-telescope-in-memory-store.md) | Telescope in-memory store (module removed) | Deprecated | Not applicable | Historical |
| [006](006-module-health-indicators.md) | Module-level health indicators; messaging is non-critical | Accepted | Implemented | Current |
| [007](007-tenancy-and-rls-bypass.md) | Tenancy mode and RLS bypass | Superseded | Not applicable | Historical |
| [008](008-canonical-organization-tenant.md) | The tenant (once "organization") is the canonical tenant boundary | Accepted | Implementation diverged | Current |
| [009](009-url-tenant-resolution.md) | The tenant comes from the URL slug | Accepted | Implementation diverged | Current |
| [010](010-rls-transaction-contract.md) | Transaction-local RLS contract | Accepted | Implemented | Current |
| [011](011-cedar-precedence.md) | Cedar ABAC precedence and policy governance | Superseded | Not applicable | Historical |
| [012](012-system-operations.md) | Allow-listed system operations | Accepted | Implemented | Current |
| [013](013-organization-location-ownership.md) | Tenant and location ownership; all-stores or selected-stores scope | Accepted | Implementation diverged | Current |
| [014](014-org-scoped-rewardhub.md) | Tenant-scoped RewardHub | Accepted | Implementation diverged | Current |
| [015](015-transactional-outbox-and-inbox.md) | Transactional outbox and consumer inbox | Accepted | Implemented | Current |
| [016](016-standard-error-envelope.md) | Standard error envelope and global exception filter | Accepted | Implemented | Current |
| [017](017-unified-request-context.md) | One typed request context and a separate RLS store | Accepted | Implemented | Partially current |
| [018](018-strict-typescript-and-as-const-ban.md) | Strict TypeScript flags and the `as const` ban | Accepted | Implemented | Current |
| [019](019-tanstack-form-standard.md) | TanStack Form is the form standard | Accepted | Implemented | Current |
| [020](020-payments-provider-port.md) | Payments as a provider-neutral port | Accepted | Implemented | Current |
| [021](021-list-query-grammar.md) | One list-query grammar | Accepted | Implemented | Current |
| [022](022-response-contracts.md) | Response contracts for every endpoint | Accepted | Implemented | Current |
| [023](023-client-state-feature-stores.md) | Client state as Zustand feature stores | Accepted | Implemented | Current |
| [024](024-confluent-kafka-client.md) | Confluent Kafka client (client choice replaced by 088) | Accepted | Implementation diverged | Partially current |
| [025](025-global-http-audit-log.md) | One global, append-only HTTP audit log, kept forever | Accepted | Implemented | Current |
| [026](026-kernel-first-authorization.md) | One in-house authorization kernel behind one global guard | Accepted | Implemented | Partially current |
| [027](027-fastify-http-adapter.md) | Fastify as the API's HTTP adapter | Accepted | Implemented | Current |
| [028](028-epoch-millisecond-timestamps.md) | Epoch-millisecond timestamps everywhere | Accepted | Implemented | Current |
| [029](029-mobile-client-body-token-transport.md) | Mobile is a client type with body-delivered tokens | Accepted | Implemented | Current |
| [030](030-shared-design-token-source.md) | One platform-neutral design token source | Accepted | Implemented | Current |
| [031](031-jest-expo-for-mobile-tests.md) | jest-expo for the mobile app's tests | Accepted | Implemented | Current |
| [032](032-uniwind-for-mobile-styling.md) | Uniwind for mobile styling | Accepted | Implemented | Current |
| [033](033-mobile-forced-upgrade.md) | Minimum supported mobile app version (forced upgrade) | Accepted | Implemented | Current |
| [034](034-immediate-per-session-revocation.md) | Immediate per-session revocation (`sid` in access tokens) | Accepted | Implemented | Current |
| [035](035-signup-referrals.md) | Signup referrals: immutable rotating codes, registration-only, no payout | Accepted | Implemented | Current |
| [036](036-mobile-floating-tab-bar.md) | Floating tab bar, Reanimated and Lucide on mobile | Accepted | Implemented | Current |
| [037](037-mobile-typefaces.md) | The web's typefaces on mobile | Accepted | Implemented | Partially current |
| [038](038-mobile-app-drawer.md) | The mobile app drawer | Accepted | Implemented | Partially current |
| [039](039-mobile-auth-layout.md) | The mobile auth layout | Accepted | Implemented | Current |
| [040](040-brand-mark.md) | One brand mark from the token source | Accepted | Implemented | Current |
| [041](041-mobile-onboarding-and-transitions.md) | Mobile onboarding and named screen transitions | Accepted | Implemented | Current |
| [042](042-mobile-demo-quick-sign-in.md) | Quick sign-in with demo accounts on mobile, never in a store build | Accepted | Implemented | Current |
| [043](043-mobile-launch-screen-and-app-icon.md) | Mobile launch screen and app icon from the token source | Accepted | Implemented | Current |
| [044](044-mobile-motion-and-navigation-theme.md) | Mobile motion, navigation theme and launch animation | Accepted | Implemented | Partially current |
| [045](045-github-contributions-integration.md) | GitHub contributions: server token, repository allowlist, cache | Accepted | Implementation diverged | Partially current |
| [046](046-mobile-app-shell-and-page-header.md) | Mobile app shell and a page header that is not a bar | Accepted | Implemented | Current |
| [047](047-mobile-action-feedback-toasts.md) | Mobile action feedback through toasts | Accepted | Implemented | Current |
| [048](048-mobile-analytics-screen.md) | Mobile Analytics tab: UI only, sample data | Accepted | Implemented | Current |
| [049](049-shared-app-shell-and-sidebar-motion.md) | One app shell for admin, web and merchant | Accepted | Implemented | Current |
| [050](050-server-rendered-session.md) | The auth store starts from the server-rendered session | Accepted | Implemented | Current |
| [051](051-database-change-audit-trail.md) | Every row change is recorded by a database trigger | Accepted | Implemented | Current |
| [052](052-github-pull-requests.md) | GitHub pull requests through each admin's own token | Accepted | Implemented | Current |
| [053](053-react-native-ui-kit.md) | React Native UI kit (`@workspace/ui-native`) | Accepted | Implemented | Current |
| [054](054-in-house-qr-encoder.md) | One in-house QR encoder | Accepted | Implemented | Current |
| [055](055-mobile-qr-scanning-and-till.md) | QR scanning on mobile; the till pairs as a POS terminal | Accepted | Implemented | Current |
| [056](056-in-house-pdf-viewer.md) | In-house PDF viewer around each platform's engine | Accepted | Implemented | Current |
| [057](057-cross-platform-image-resizer-and-carousel.md) | One image-resize geometry; carousel parity | Accepted | Implemented | Current |
| [058](058-ddd-modular-monolith-bounded-contexts.md) | One deployable API, bounded contexts, zod in the domain | Accepted | Implemented | Partially current |
| [059](059-selective-cqrs-and-event-mechanisms.md) | Selective CQRS; three event mechanisms | Accepted | Implemented | Partially current |
| [060](060-durable-email-through-outbox.md) | Email requested in the business transaction, sent through BullMQ | Accepted | Implemented | Current |
| [061](061-idempotent-duplicate-wait-and-replay.md) | An idempotent duplicate waits on a key lock, then replays | Accepted | Implemented | Current |
| [062](062-tenancy-modes-and-isolation.md) | Tenancy modes without bypasses | Accepted | Implemented | Current |
| [063](063-oxlint-oxfmt-typescript-7-and-tsrs.md) | Oxlint, Oxfmt, TypeScript 7 and tsrs | Accepted | Implemented | Current |
| [064](064-plain-text-transaction-log.md) | Plain-text transaction log per day | Accepted | Implemented | Current |
| [065](065-nord-theme.md) | Nord as a third theme | Accepted | Implemented | Current |
| [066](066-nuqs-url-state-engine.md) | nuqs as the URL-state engine | Accepted | Implemented | Current |
| [067](067-unified-authorization-model.md) | One authorization model: deny by default, four allow paths, RLS first | Accepted | Partially implemented | Partially current |
| [068](068-platform-operations-console.md) | Platform operations console | Accepted | Implemented | Current |
| [069](069-in-house-application-observability.md) | In-house application observability (withdrawn, never built) | Deprecated | Not implemented | Historical |
| [070](070-multi-channel-notifications.md) | Multi-channel notifications | Accepted | Implemented | Current |
| [071](071-unified-rate-limiting.md) | Unified rate limiting | Accepted | Implemented | Current |
| [072](072-distributed-cache.md) | One typed, tenant-safe distributed cache | Accepted | Implemented | Current |
| [073](073-broadcasts-and-tenant-customers.md) | Broadcasts and tenant customers | Accepted | Implemented | Current |
| [074](074-reward-free-item-and-pos-offer.md) | A reward's free item and its till offer | Accepted | Implemented | Current |
| [075](075-platform-deploys.md) | Platform deploys: pm2 on a Droplet through GitHub Actions | Accepted | Implemented | Current |
| [076](076-internationalisation.md) | English, Malay, Mandarin and Tamil | Accepted | Implemented | Current |
| [077](077-personal-data-export-and-erasure.md) | Personal-data export and account erasure | Accepted | Implemented | Current |
| [078](078-migration-governance-and-audit-retention.md) | Migration governance and audit retention | Accepted | Implemented | Current |
| [079](079-mobile-visual-system.md) | The mobile app's own visual system | Accepted | Implemented | Current |
| [080](080-passkeys.md) | Passkeys on every app | Accepted | Implemented | Current |
| [081](081-inbound-webhook-receiver.md) | One receiver for inbound webhooks | Accepted | Implemented | Current |
| [082](082-outgoing-webhooks.md) | Outgoing webhooks for integrators | Accepted | Implemented | Current |
| [083](083-generated-standard-rls-policies.md) | Generated standard RLS policies | Accepted | Implemented | Partially current |
| [084](084-docs-sync-sources.md) | Docs written in a tool and synced to Git (now the optional pull mode) | Accepted | Implemented | Partially current |
| [085](085-customer-tiers.md) | Customer tiers | Accepted | Implemented | Current |
| [086](086-feature-flag-revisions.md) | Feature flag revisions | Accepted | Implemented | Current |
| [087](087-feature-flags-v2.md) | Feature flags v2 | Accepted | Implemented | Current |
| [088](088-platformatic-kafka-client.md) | Pure-JavaScript Kafka client (`@platformatic/kafka`) | Accepted | Implemented | Current |
| [089](089-generated-security-sql.md) | All security SQL generated from TypeScript | Accepted | Implemented | Current |
| [090](090-permission-level-tenant-rls.md) | Permission-level RLS on tenant tables | Accepted | Implemented | Current |
| [091](091-casl-frontend-ability.md) | CASL on the frontend as a projection of the API | Accepted | Implemented | Current |
| [092](092-route-verbs-and-per-record-decisions.md) | One verb per route; per-record decisions | Accepted | Implemented | Current |
| [093](093-per-statement-permission-checks.md) | Permission checks once per statement | Accepted | Implemented | Current |
| [094](094-per-endpoint-api-versioning.md) | Per-endpoint API versioning with inheritance | Accepted | Partially implemented | Current |
| [095](095-shutdown-finishes-work-before-closing-connections.md) | Shutdown finishes work, then closes connections | Accepted | Implemented | Current |
| [096](096-single-port-reads-are-application-services.md) | A read through one read port is an application-service method | Superseded | Not applicable | Historical |
| [097](097-one-data-table.md) | One data table (`DataTable` + `Spreadsheet`) | Accepted | Partially implemented | Current |
| [098](098-restrictive-tenant-boundary.md) | A restrictive tenant boundary on every tenant table | Accepted | Implemented | Current |
| [099](099-reusable-api-parts-as-public-packages.md) | Reusable API parts as public packages | Accepted | Partially implemented | Current |
| [100](100-effect-at-the-vendor-edge.md) | Effect at the vendor edge | Accepted | Partially implemented | Current |
| [101](101-commands-and-queries-are-plain-services.md) | Commands and queries are plain services | Accepted | Partially implemented | Current |
| [102](102-domain-model-only-where-there-are-invariants.md) | A domain model only where there are invariants | Accepted | Partially implemented | Current |
| [103](103-rabbitmq-removed.md) | RabbitMQ removed | Accepted | Implemented | Current |
| [104](104-git-owns-the-docs-notion-mirrors-them.md) | Git owns the docs; Notion mirrors them | Accepted | Implemented | Current |
| [105](105-nestjs-stays-the-backend-go-migration-on-hold.md) | NestJS stays the backend; the Go migration is on hold | Accepted | Implemented | Current |
| [106](106-explicit-deny-for-platform-overrides.md) | Explicit DENY for platform direct overrides | Accepted | Implemented | Current |
| [RabbitMQ placeholder](rabbitmq-placeholder.md) | RabbitMQ as an infrastructure placeholder (un-numbered) | Superseded | Not applicable | Historical |

## Pending decisions

Not yet ADRs: each needs the owner's choice first.

| Topic | Options | Where |
| --- | --- | --- |
| Managed KMS for tenant keys (`TENANT_KMS_PROVIDER`, only `local` today) | Vault / OpenBao Transit, GCP Cloud KMS, Azure Key Vault, Infisical (and AWS KMS) | [Encryption and KMS](../technical/security/encryption-and-kms.md) |
| Malware scanner (`MALWARE_SCANNER`, only `none` today) | AWS GuardDuty Malware Protection for S3 (planned) | [Storage](../technical/storage/overview.md) |
| Approximate location for device sessions (`SESSION_LOCATION_PROVIDER`, only `none` today; the `SessionLocationResolver` port and its `location_*` columns exist) | MaxMind GeoLite2 (free, needs an account, license key and periodic database download), a paid GeoIP lookup API | [ADR 034](034-immediate-per-session-revocation.md) (device session details) |
