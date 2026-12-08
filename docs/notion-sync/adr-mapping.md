---
title: ADR to Notion mapping
description: "Every architecture decision record, its Git file, the Notion page it mirrors to, and its lifecycle, implementation and validity. Git is authoritative; Notion holds a mirror written by pnpm docs:sync. Nothing here has been sent to Notion yet."
order: 258
author: Platform Team
category: Engineering
date: 1796688000000
lastUpdated: 1796688000000
editedAt: 1796688000000
coverImage: /images/covers/notion-sync/adr-mapping.webp
tags:
  - adr
  - notion
  - docs
---

## How ADRs reach Notion

- **Git is authoritative** ([ADR 104](../adr/104-git-owns-the-docs-notion-mirrors-them.md)). Notion never holds its own
  copy of a decision: each ADR page in Notion is the mirror of one file in `docs/adr/`, written by `pnpm docs:sync`.
- **The Notion ADR index is the mirrored [`docs/adr/README.md`](../adr/README.md)** (Notion page
  `4239d76a-7ff8-81be-a562-d06e95ebc822`). Its "Views" and "Every decision" tables separate current decisions from
  superseded, deprecated and historical ones, so Notion shows the same split as Git.
- **Superseded and deprecated ADRs stay** as pages, marked by the ADR metadata table at the top of each page and
  linked to their successor. They are history, not instructions.
- **Idempotent:** the mirror matches each file to its existing page (its own manifest, then the pull's
  `docs/sync/manifest.json`, then the page's address in Notion's folder tree), updates only pages whose file changed,
  and **refuses to overwrite a page edited in Notion** since it was last seen, listing it for a person to resolve.
  `--dry-run` shows the plan without writing.

## State on 2026-12-08

| Item | State |
| --- | --- |
| Pages sent to Notion by this work | **None.** No run against Notion has been made |
| Notion page ids below | Recorded by the last Notion → Git pull in `docs/sync/manifest.json`; not re-checked against the live workspace |
| ADR pages with a recorded Notion page | 98 (ADR 001–097 and the placeholder), plus the index |
| ADR pages the first mirror run creates | 9 (ADR 098–106) |
| Next step (owner) | `pnpm docs:sync --dry-run` with the write token, read the plan (including any refused pages), then `pnpm docs:sync` |

`apps/docs/src/lib/__tests__/adr-records.test.ts` checks that this table lists every ADR once and that its
lifecycle, implementation and validity match each record's own metadata.

## Mapping

| ADR | Title | Git source | Notion page | Lifecycle | Implementation | Validity | Superseded by | Last verified |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ADR 001 | Permission-First RBAC Architecture | [001-permission-first-rbac.md](../adr/001-permission-first-rbac.md) | `4239d76a-7ff8-819f-aeb7-d701d211f2ba` | Accepted | Implemented | Partially current | ADR 067 (in part) | 2026-12-08 |
| ADR 002 | Explicit Junction Tables for RBAC Relationships | [002-explicit-junction-tables.md](../adr/002-explicit-junction-tables.md) | `4239d76a-7ff8-819d-94b1-dab67bcb443d` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 003 | JWT Contains Identity Only | [003-jwt-identity-only.md](../adr/003-jwt-identity-only.md) | `4239d76a-7ff8-8117-819c-df11c772940b` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 004 | Authorization Caching Strategy | [004-authorization-caching.md](../adr/004-authorization-caching.md) | `4239d76a-7ff8-8153-8341-c28ffc92c98f` | Accepted | Implementation diverged | Partially current | ADR 072 (in part) | 2026-12-08 |
| ADR 005 | Telescope In-Memory Store with Optional Postgres Persistence | [005-telescope-in-memory-store.md](../adr/005-telescope-in-memory-store.md) | `4239d76a-7ff8-81b9-8d6e-f1d7cbf0dc0d` | Deprecated | Not applicable | Historical | — | 2026-12-08 |
| ADR 006 | Module-Level Health Indicators | [006-module-health-indicators.md](../adr/006-module-health-indicators.md) | `4239d76a-7ff8-8128-8d50-d2625f1976b9` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 007 | Tenancy Mode and RLS Bypass | [007-tenancy-and-rls-bypass.md](../adr/007-tenancy-and-rls-bypass.md) | `4239d76a-7ff8-8122-a792-dc4d2584c8ea` | Superseded | Not applicable | Historical | ADR 062 | 2026-12-08 |
| ADR 008 | Canonical Organization Tenant Boundary | [008-canonical-organization-tenant.md](../adr/008-canonical-organization-tenant.md) | `4239d76a-7ff8-8161-bf0b-d613a16923bc` | Accepted | Implementation diverged | Current | — | 2026-12-08 |
| ADR 009 | URL-Derived Tenant Resolution | [009-url-tenant-resolution.md](../adr/009-url-tenant-resolution.md) | `4239d76a-7ff8-815b-adf7-c268cdc273c6` | Accepted | Implementation diverged | Current | — | 2026-12-08 |
| ADR 010 | Transaction-Local RLS Contract | [010-rls-transaction-contract.md](../adr/010-rls-transaction-contract.md) | `4239d76a-7ff8-81eb-80c0-fcbbbe261595` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 011 | Cedar ABAC Precedence and Policy Governance | [011-cedar-precedence.md](../adr/011-cedar-precedence.md) | `4239d76a-7ff8-8116-868d-fb05fda65660` | Superseded | Not applicable | Historical | ADR 067 | 2026-12-08 |
| ADR 012 | Allowlisted System Operations | [012-system-operations.md](../adr/012-system-operations.md) | `4239d76a-7ff8-811f-bf9a-d2a844d064eb` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 013 | Organization and Location Ownership | [013-organization-location-ownership.md](../adr/013-organization-location-ownership.md) | `4239d76a-7ff8-81e2-8007-e96d40df57d0` | Accepted | Implementation diverged | Current | — | 2026-12-08 |
| ADR 014 | Org-Scoped RewardHub | [014-org-scoped-rewardhub.md](../adr/014-org-scoped-rewardhub.md) | `4239d76a-7ff8-8159-bca9-ef9d7901cef2` | Accepted | Implementation diverged | Current | — | 2026-12-08 |
| ADR 015 | Transactional Outbox and Consumer Inbox | [015-transactional-outbox-and-inbox.md](../adr/015-transactional-outbox-and-inbox.md) | `4239d76a-7ff8-8113-bb5e-dd3249471cd3` | Accepted | Implemented | Current | ADR 060 (in part) | 2026-12-08 |
| ADR 016 | Standard Error Envelope and Global Exception Filter | [016-standard-error-envelope.md](../adr/016-standard-error-envelope.md) | `4239d76a-7ff8-81a5-9408-c34f6918bab1` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 017 | One Typed Request Context and a Separate RLS Store | [017-unified-request-context.md](../adr/017-unified-request-context.md) | `4239d76a-7ff8-81c4-9d83-f4b43074e422` | Accepted | Implemented | Partially current | ADR 058 (in part) | 2026-12-08 |
| ADR 018 | Strict TypeScript Flags Everywhere and the `as const` Ban | [018-strict-typescript-and-as-const-ban.md](../adr/018-strict-typescript-and-as-const-ban.md) | `4239d76a-7ff8-8103-8c62-eee0a76f6c21` | Accepted | Implemented | Current | ADR 063 (in part) | 2026-12-08 |
| ADR 019 | TanStack Form Is the Form Standard | [019-tanstack-form-standard.md](../adr/019-tanstack-form-standard.md) | `4239d76a-7ff8-81cc-a6c9-f5c3f357a9e1` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 020 | Payments as a Provider-Neutral Port (No Real Provider Yet) | [020-payments-provider-port.md](../adr/020-payments-provider-port.md) | `4239d76a-7ff8-81d9-aaf8-cfe4267b4254` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 021 | One List-Query Grammar (Sort Whitelist, Filter AST, Keyset Cursors) | [021-list-query-grammar.md](../adr/021-list-query-grammar.md) | `4239d76a-7ff8-8158-8f20-c2fc6a76e7a3` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 022 | Response Contracts for Every Endpoint | [022-response-contracts.md](../adr/022-response-contracts.md) | `4239d76a-7ff8-819b-9c13-d2604252841c` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 023 | Client State as NgRx-Style Zustand Feature Stores | [023-client-state-feature-stores.md](../adr/023-client-state-feature-stores.md) | `4239d76a-7ff8-8191-b956-d39c4d54e6fe` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 024 | Confluent Kafka Client (librdkafka) Instead of kafkajs | [024-confluent-kafka-client.md](../adr/024-confluent-kafka-client.md) | `4239d76a-7ff8-8147-aae7-c878bfb7a80f` | Accepted | Implementation diverged | Partially current | ADR 088 (in part) | 2026-12-08 |
| ADR 025 | One Global, Append-Only HTTP Audit Log | [025-global-http-audit-log.md](../adr/025-global-http-audit-log.md) | `4239d76a-7ff8-81ad-a90c-ffa246aca99d` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 026 | One In-House Authorization Kernel Behind One Global Guard | [026-kernel-first-authorization.md](../adr/026-kernel-first-authorization.md) | `4239d76a-7ff8-81e7-ac95-f45b9527731f` | Accepted | Implemented | Partially current | ADR 058 (in part), ADR 067 (in part) | 2026-12-08 |
| ADR 027 | Fastify as the API's HTTP Adapter | [027-fastify-http-adapter.md](../adr/027-fastify-http-adapter.md) | `4239d76a-7ff8-81e7-9e1d-fb9e4dec24c2` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 028 | Epoch-Millisecond Timestamps Everywhere | [028-epoch-millisecond-timestamps.md](../adr/028-epoch-millisecond-timestamps.md) | `4239d76a-7ff8-814e-bd52-e22648d93564` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 029 | Mobile Is a Client Type With Body-Delivered Tokens | [029-mobile-client-body-token-transport.md](../adr/029-mobile-client-body-token-transport.md) | `4239d76a-7ff8-81b7-a1ba-fe8585782bc4` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 030 | One Platform-Neutral Design Token Source | [030-shared-design-token-source.md](../adr/030-shared-design-token-source.md) | `4239d76a-7ff8-817b-99cc-ddd5be817c5b` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 031 | jest-expo for the Mobile App's Tests | [031-jest-expo-for-mobile-tests.md](../adr/031-jest-expo-for-mobile-tests.md) | `4239d76a-7ff8-8100-a3d8-c7944edc9482` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 032 | Uniwind (Free) for Mobile Styling | [032-uniwind-for-mobile-styling.md](../adr/032-uniwind-for-mobile-styling.md) | `4239d76a-7ff8-81ee-bb1f-d2f4c6a410df` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 033 | Minimum Supported Mobile App Version (Forced Upgrade) | [033-mobile-forced-upgrade.md](../adr/033-mobile-forced-upgrade.md) | `4239d76a-7ff8-812b-9dfe-c303506f7ea8` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 034 | Immediate Per-Session Revocation | [034-immediate-per-session-revocation.md](../adr/034-immediate-per-session-revocation.md) | `4239d76a-7ff8-81da-b5da-cbea0adc59a0` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 035 | Signup Referrals | [035-signup-referrals.md](../adr/035-signup-referrals.md) | `4239d76a-7ff8-81ae-8df2-fa3bfd7fa30a` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 036 | Floating Tab Bar, Reanimated and Lucide on Mobile | [036-mobile-floating-tab-bar.md](../adr/036-mobile-floating-tab-bar.md) | `4239d76a-7ff8-81f5-b2c8-c608e32e7a69` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 037 | The Web's Typefaces on Mobile | [037-mobile-typefaces.md](../adr/037-mobile-typefaces.md) | `4239d76a-7ff8-81e5-aea2-f248dd5f43d2` | Accepted | Implemented | Partially current | — | 2026-12-08 |
| ADR 038 | The Mobile App Drawer | [038-mobile-app-drawer.md](../adr/038-mobile-app-drawer.md) | `4239d76a-7ff8-8139-9fd4-c4a6a55edc44` | Accepted | Implemented | Partially current | ADR 046 (in part) | 2026-12-08 |
| ADR 039 | The Mobile Auth Layout | [039-mobile-auth-layout.md](../adr/039-mobile-auth-layout.md) | `4239d76a-7ff8-81fd-9d9e-c887831cdb4f` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 040 | One Brand Mark, from the Token Source | [040-brand-mark.md](../adr/040-brand-mark.md) | `4239d76a-7ff8-812d-8610-d1612016d259` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 041 | Mobile Onboarding and Screen Transitions | [041-mobile-onboarding-and-transitions.md](../adr/041-mobile-onboarding-and-transitions.md) | `4239d76a-7ff8-814e-8ba1-d0676b54baa2` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 042 | Quick Sign-In with Demo Accounts on Mobile | [042-mobile-demo-quick-sign-in.md](../adr/042-mobile-demo-quick-sign-in.md) | `4239d76a-7ff8-81e9-b357-f71a7c1353b4` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 043 | Mobile Launch Screen and App Icon | [043-mobile-launch-screen-and-app-icon.md](../adr/043-mobile-launch-screen-and-app-icon.md) | `4239d76a-7ff8-8117-bc03-f28ce1099cbd` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 044 | Mobile Motion, Navigation Theme and the Launch Moment | [044-mobile-motion-and-navigation-theme.md](../adr/044-mobile-motion-and-navigation-theme.md) | `4239d76a-7ff8-817a-a015-f9f5ee0ce6f7` | Accepted | Implemented | Partially current | ADR 046 (in part) | 2026-12-08 |
| ADR 045 | GitHub Contributions — Server Token, Repository Allowlist, In-Memory Stale-on-Failure Cache | [045-github-contributions-integration.md](../adr/045-github-contributions-integration.md) | `4239d76a-7ff8-81a6-b3b1-d4deb3ef1949` | Accepted | Implementation diverged | Partially current | ADR 072 (in part) | 2026-12-08 |
| ADR 046 | Mobile App Shell and a Page Header That Is Not a Bar | [046-mobile-app-shell-and-page-header.md](../adr/046-mobile-app-shell-and-page-header.md) | `4239d76a-7ff8-818f-875b-d12e411a0c7a` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 047 | Mobile Action Feedback Through Toasts | [047-mobile-action-feedback-toasts.md](../adr/047-mobile-action-feedback-toasts.md) | `4239d76a-7ff8-81eb-b7f3-c48badb8dd74` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 048 | Mobile Analytics Screen (UI Only, Sample Data in the API's Shape) | [048-mobile-analytics-screen.md](../adr/048-mobile-analytics-screen.md) | `4239d76a-7ff8-81d3-9f87-f189d54e080d` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 049 | One App Shell for Admin, Web and Merchant (App Shell 3), and a Sidebar That Moves on One Spring | [049-shared-app-shell-and-sidebar-motion.md](../adr/049-shared-app-shell-and-sidebar-motion.md) | `4239d76a-7ff8-8167-9716-c8604f58cabd` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 050 | The Auth Store Starts From the Session the Server Rendered For | [050-server-rendered-session.md](../adr/050-server-rendered-session.md) | `4239d76a-7ff8-81d9-89ed-c889d974692b` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 051 | Every Row Change Is Recorded by the Database Itself | [051-database-change-audit-trail.md](../adr/051-database-change-audit-trail.md) | `4239d76a-7ff8-815e-ba1f-cc4f26f5a1ea` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 052 | GitHub Pull Requests — Per-Admin Token, Writes as the Admin, Webhook-Driven Live Updates | [052-github-pull-requests.md](../adr/052-github-pull-requests.md) | `4239d76a-7ff8-8116-be26-c08517d41486` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 053 | The React Native UI Kit — packages/ui-native, the Web Kit's Twin | [053-react-native-ui-kit.md](../adr/053-react-native-ui-kit.md) | `4239d76a-7ff8-819d-ba67-e66fc1c0f5d5` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 054 | An In-House QR Code Encoder in packages/shared | [054-in-house-qr-encoder.md](../adr/054-in-house-qr-encoder.md) | `4239d76a-7ff8-819a-b782-eca9a794605e` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 055 | QR Scanning on Mobile Only, Through expo-camera, for the Till | [055-mobile-qr-scanning-and-till.md](../adr/055-mobile-qr-scanning-and-till.md) | `4239d76a-7ff8-81bf-85c5-d38b9bf7ef4c` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 056 | An In-House PDF Viewer on Each Platform's Own PDF Engine | [056-in-house-pdf-viewer.md](../adr/056-in-house-pdf-viewer.md) | `4239d76a-7ff8-81af-822d-d637bbe578d5` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 057 | One Image-Resize Geometry, and Carousel Parity, on Every Platform | [057-cross-platform-image-resizer-and-carousel.md](../adr/057-cross-platform-image-resizer-and-carousel.md) | `4239d76a-7ff8-81e2-b2e2-ff4a130fa761` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 058 | DDD Modular Monolith and Bounded Contexts | [058-ddd-modular-monolith-bounded-contexts.md](../adr/058-ddd-modular-monolith-bounded-contexts.md) | `4239d76a-7ff8-81dc-a52e-c5de4cb95a78` | Accepted | Implemented | Partially current | — | 2026-12-08 |
| ADR 059 | Selective CQRS and Three Event Mechanisms | [059-selective-cqrs-and-event-mechanisms.md](../adr/059-selective-cqrs-and-event-mechanisms.md) | `4239d76a-7ff8-818d-8647-da55b66152e0` | Accepted | Implemented | Partially current | ADR 101 (in part) | 2026-12-08 |
| ADR 060 | Durable Email Through the Outbox | [060-durable-email-through-outbox.md](../adr/060-durable-email-through-outbox.md) | `4239d76a-7ff8-81f9-bb3e-c0723b4b3cde` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 061 | Idempotent Duplicates Wait on a Key Lock, Then Replay | [061-idempotent-duplicate-wait-and-replay.md](../adr/061-idempotent-duplicate-wait-and-replay.md) | `4239d76a-7ff8-81d4-a795-e27266ff933f` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 062 | Tenancy Modes Without Bypasses | [062-tenancy-modes-and-isolation.md](../adr/062-tenancy-modes-and-isolation.md) | `4239d76a-7ff8-81c3-babc-fa3d2a94876b` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 063 | Oxlint, Oxfmt, TypeScript 7 and tsrs | [063-oxlint-oxfmt-typescript-7-and-tsrs.md](../adr/063-oxlint-oxfmt-typescript-7-and-tsrs.md) | `4239d76a-7ff8-81da-9660-f5df65ed810b` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 064 | Plain-text transaction log through BullMQ | [064-plain-text-transaction-log.md](../adr/064-plain-text-transaction-log.md) | `4239d76a-7ff8-817c-b8ca-eda504462072` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 065 | Nord as a third theme | [065-nord-theme.md](../adr/065-nord-theme.md) | `4239d76a-7ff8-8159-b608-c1527b36756c` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 066 | nuqs as the URL-state engine, and no other tab's rows under a tab | [066-nuqs-url-state-engine.md](../adr/066-nuqs-url-state-engine.md) | `4239d76a-7ff8-81d5-bf6b-efbb473d1f51` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 067 | One authorization model — roles, grants, shares, ownership and RLS | [067-unified-authorization-model.md](../adr/067-unified-authorization-model.md) | `4239d76a-7ff8-81e4-a815-f8687dd79a9b` | Accepted | Partially implemented | Partially current | ADR 106 (in part) | 2026-12-08 |
| ADR 068 | Platform operations — server monitoring, database backups and load tests | [068-platform-operations-console.md](../adr/068-platform-operations-console.md) | `4239d76a-7ff8-81d7-9783-cd9f61ddaff2` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 069 | In-house application observability — our own agents, collector and Observe console | [069-in-house-application-observability.md](../adr/069-in-house-application-observability.md) | `4239d76a-7ff8-8176-bf52-f93427a49476` | Deprecated | Not implemented | Historical | — | 2026-12-08 |
| ADR 070 | Multi-channel notifications — one catalog for in-app, push, email and SMS | [070-multi-channel-notifications.md](../adr/070-multi-channel-notifications.md) | `4239d76a-7ff8-8165-84a8-d757094cbe5f` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 071 | Unified rate limiting — one atomic limiter, named policies, penalties and tenant overrides | [071-unified-rate-limiting.md](../adr/071-unified-rate-limiting.md) | `4239d76a-7ff8-8168-b992-d8496b66a247` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 072 | Distributed cache — one typed, tenant-safe, encrypted, two-tier cache on one Redis | [072-distributed-cache.md](../adr/072-distributed-cache.md) | `4239d76a-7ff8-8100-b2de-e125ed57bec6` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 073 | Broadcasts and tenant customers — person-written notifications with consent, limits and review | [073-broadcasts-and-tenant-customers.md](../adr/073-broadcasts-and-tenant-customers.md) | `4239d76a-7ff8-8117-a830-f4961a0e8ca8` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 074 | A reward's free item, and its offer in the till's answers | [074-reward-free-item-and-pos-offer.md](../adr/074-reward-free-item-and-pos-offer.md) | `4239d76a-7ff8-8145-9819-f257256bdead` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 075 | Platform deploys — pm2 on a Droplet, triggered by GitHub Actions through a one-command SSH gate | [075-platform-deploys.md](../adr/075-platform-deploys.md) | `4239d76a-7ff8-815b-b43b-eca0bc62ab78` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 076 | Internationalisation — typed label packs in English, Malay, Mandarin and Tamil | [076-internationalisation.md](../adr/076-internationalisation.md) | `4239d76a-7ff8-81f1-a5be-c4afeef3ed63` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 077 | Personal-data export and account erasure | [077-personal-data-export-and-erasure.md](../adr/077-personal-data-export-and-erasure.md) | `4239d76a-7ff8-817c-a0b3-cb6defd5577b` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 078 | Migration governance and audit-record retention | [078-migration-governance-and-audit-retention.md](../adr/078-migration-governance-and-audit-retention.md) | `4239d76a-7ff8-8184-9878-f6d70da7795d` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 079 | The Mobile App's Own Visual System | [079-mobile-visual-system.md](../adr/079-mobile-visual-system.md) | `4239d76a-7ff8-81ef-af87-ea849ea440b7` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 080 | Passkeys | [080-passkeys.md](../adr/080-passkeys.md) | `4239d76a-7ff8-813d-ae4a-da894a70482b` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 081 | One Receiver for Inbound Webhooks | [081-inbound-webhook-receiver.md](../adr/081-inbound-webhook-receiver.md) | `4239d76a-7ff8-8125-9276-faac2c461434` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 082 | Outgoing Webhooks for Integrators | [082-outgoing-webhooks.md](../adr/082-outgoing-webhooks.md) | `4239d76a-7ff8-819b-8327-d2054cc1562f` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 083 | Generated Standard RLS Policies | [083-generated-standard-rls-policies.md](../adr/083-generated-standard-rls-policies.md) | `4239d76a-7ff8-8107-9865-d8872c6cf4a9` | Accepted | Implemented | Partially current | ADR 089 (in part) | 2026-12-08 |
| ADR 084 | Docs Written in a Tool, Synced Through Reviewed Pull Requests | [084-docs-sync-sources.md](../adr/084-docs-sync-sources.md) | `4239d76a-7ff8-8174-bdfd-d315c0c3d882` | Accepted | Implemented | Partially current | ADR 104 (in part) | 2026-12-08 |
| ADR 085 | Customer Tiers | [085-customer-tiers.md](../adr/085-customer-tiers.md) | `4239d76a-7ff8-8146-8ae7-d92812f09bf6` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 086 | Feature Flag Revisions | [086-feature-flag-revisions.md](../adr/086-feature-flag-revisions.md) | `4239d76a-7ff8-81bd-9e1d-fe876ca32d89` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 087 | Feature Flags v2 | [087-feature-flags-v2.md](../adr/087-feature-flags-v2.md) | `4239d76a-7ff8-8114-bd1f-d511a74b0f10` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 088 | Pure-JavaScript Kafka Client (@platformatic/kafka) | [088-platformatic-kafka-client.md](../adr/088-platformatic-kafka-client.md) | `4239d76a-7ff8-81ad-912a-fe361f114fd7` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 089 | All Security SQL Generated From TypeScript | [089-generated-security-sql.md](../adr/089-generated-security-sql.md) | `4239d76a-7ff8-8128-8d47-f46d74bedcf5` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 090 | Permission-Level Row-Level Security on Tenant Tables | [090-permission-level-tenant-rls.md](../adr/090-permission-level-tenant-rls.md) | `4239d76a-7ff8-8103-b63e-c6d82763a6f3` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 091 | CASL on the Frontend, as a Projection of the API's Decisions | [091-casl-frontend-ability.md](../adr/091-casl-frontend-ability.md) | `4239d76a-7ff8-8111-bce2-d7a8271a1cfd` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 092 | One Verb per Route, Per-Record Decisions, and the Guard Rails Around Them | [092-route-verbs-and-per-record-decisions.md](../adr/092-route-verbs-and-per-record-decisions.md) | `4239d76a-7ff8-810a-ba97-d734e702fbcc` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 093 | Permission Checks Evaluated Once per Statement, Not per Row | [093-per-statement-permission-checks.md](../adr/093-per-statement-permission-checks.md) | `4239d76a-7ff8-814b-aab2-f34d3379a3e4` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 094 | Per-Endpoint API Versioning with Inheritance | [094-per-endpoint-api-versioning.md](../adr/094-per-endpoint-api-versioning.md) | `4239d76a-7ff8-8198-ad2a-d4ea3027a0c7` | Accepted | Partially implemented | Current | — | 2026-12-08 |
| ADR 095 | Shutdown Finishes the Work in Progress, Then Closes the Connections | [095-shutdown-finishes-work-before-closing-connections.md](../adr/095-shutdown-finishes-work-before-closing-connections.md) | `4239d76a-7ff8-810a-b84c-c4f94fb819dd` | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 096 | A Read Through One Read Port Is an Application-Service Method | [096-single-port-reads-are-application-services.md](../adr/096-single-port-reads-are-application-services.md) | `4239d76a-7ff8-8168-ad07-e1dea2523ee0` | Superseded | Not applicable | Historical | ADR 101 | 2026-12-08 |
| ADR 097 | One Data Table | [097-one-data-table.md](../adr/097-one-data-table.md) | `4239d76a-7ff8-81f1-b1a5-d0271cdb49f4` | Accepted | Partially implemented | Current | — | 2026-12-08 |
| ADR 098 | A Restrictive Tenant Boundary on Every Tenant Table | [098-restrictive-tenant-boundary.md](../adr/098-restrictive-tenant-boundary.md) | Created on first mirror | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 099 | Reusable API Parts as Public Packages | [099-reusable-api-parts-as-public-packages.md](../adr/099-reusable-api-parts-as-public-packages.md) | Created on first mirror | Accepted | Partially implemented | Current | — | 2026-12-08 |
| ADR 100 | Effect at the Vendor Edge | [100-effect-at-the-vendor-edge.md](../adr/100-effect-at-the-vendor-edge.md) | Created on first mirror | Accepted | Partially implemented | Current | — | 2026-12-08 |
| ADR 101 | Commands and Queries Are Plain Services | [101-commands-and-queries-are-plain-services.md](../adr/101-commands-and-queries-are-plain-services.md) | Created on first mirror | Accepted | Partially implemented | Current | — | 2026-12-08 |
| ADR 102 | A Domain Model Only Where There Are Invariants | [102-domain-model-only-where-there-are-invariants.md](../adr/102-domain-model-only-where-there-are-invariants.md) | Created on first mirror | Accepted | Partially implemented | Current | — | 2026-12-08 |
| ADR 103 | RabbitMQ Removed | [103-rabbitmq-removed.md](../adr/103-rabbitmq-removed.md) | Created on first mirror | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 104 | Git Owns the Docs; Notion Mirrors Them | [104-git-owns-the-docs-notion-mirrors-them.md](../adr/104-git-owns-the-docs-notion-mirrors-them.md) | Created on first mirror | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 105 | NestJS Stays the Backend; the Go Migration Is on Hold | [105-nestjs-stays-the-backend-go-migration-on-hold.md](../adr/105-nestjs-stays-the-backend-go-migration-on-hold.md) | Created on first mirror | Accepted | Implemented | Current | — | 2026-12-08 |
| ADR 106 | Explicit DENY for Platform Direct Overrides | [106-explicit-deny-for-platform-overrides.md](../adr/106-explicit-deny-for-platform-overrides.md) | Created on first mirror | Accepted | Implemented | Current | — | 2026-12-08 |
| Placeholder | RabbitMQ Placeholder | [rabbitmq-placeholder.md](../adr/rabbitmq-placeholder.md) | `4239d76a-7ff8-810b-b123-e377f7738978` | Superseded | Not applicable | Historical | ADR 103 | 2026-12-08 |
