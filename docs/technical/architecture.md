---
title: Architecture
description: "The big picture: workspaces and their boundaries, runtime topology, the request lifecycle, data ownership, tenancy, messaging and API versioning — with diagrams."
order: 17
author: Platform Team
category: Engineering
date: 1791072000000
lastUpdated: 1796688000000
editedAt: 1796688000000
coverImage: /images/covers/technical/architecture.webp
tags:
  - architecture
  - system-design
  - monorepo
---

> **The baseline is [the architecture overview](../architecture/overview.md)**: what is current, approved, planned or
> historical, each linked to its ADR. This page holds the mechanics behind it: workspaces, runtime topology, the
> request lifecycle, API versioning and the build.

A Turborepo monorepo: one NestJS API (on Fastify) in front of PostgreSQL, three Next.js\
frontends, a Kafka analytics consumer, an AWS CDK stack for storage, and shared packages that make\
the API contract one zod schema from database to browser. The non-negotiable rules behind every\
design choice are in `rules/00-non-negotiables.md`; where code\
belongs in detail is `rules/01-repository-architecture.md`.

## 1. Workspaces

| Path | Package | What it is | Port |
| --- | --- | --- | --- |
| `apps/api` | `@workspace/api` | NestJS 12 on Fastify: every endpoint, auth, authorization, Prisma, queues, outbox | 8080 |
| `apps/web` | `@workspace/web` | Customer app (dashboard) | 3000 |
| `apps/admin` | `@workspace/admin` | Platform admin panel | 3001 |
| `apps/merchant` | `@workspace/merchant` | Merchant portal (`/tenants/[tenantSlug]/…`) | 3003 |
| `apps/docs` | `@workspace/docs` | This documentation site (TanStack Start, every page pre-rendered) | 3002 |
| `apps/analytics-consumer` | `@workspace/analytics-consumer` | Kafka consumer → inbox (dedupe) → `AnalyticsEvent` | — |
| `infra/aws` | `@workspace/aws-infrastructure` | CDK stack: S3 buckets, CloudFront, API upload user ([AWS S3](storage/aws-s3.md)) | — |
| `packages/shared` | `@workspace/shared` | Zod schemas, `apiContract`, `apiRoutes`, permissions — **the contract** | — |
| `packages/client` | `@workspace/client` | Typed API client (TanStack Query), auth/session, `can()`, shared auth forms | — |
| `packages/ui` | `@workspace/ui` | Presentational, data-agnostic components (shadcn/ReUI based) | — |
| `packages/messaging` | `@kit/messaging` | Reusable Redis / BullMQ / Kafka wiring (public kit package) | — |
| `packages/analytics-inbox` | `@workspace/analytics-inbox` | The analytics warehouse's Kafka inbox: idempotent claims, dead letters, retention, flag and experiment projections | — |
| `packages/tooling` | `@workspace/tooling` | Repo scripts: `ci:local`, secret scan, migration-history check, syncpack | — |
| `packages/oxlint-config`, `packages/typescript-config` |  | Shared lint and compiler presets | — |

```mermaid
flowchart BT
    shared["@workspace/shared<br/>zod contract"]
    ui["@workspace/ui<br/>presentational"] --> shared
    client["@workspace/client<br/>data + auth"] --> shared
    client --> ui
    messaging["@kit/messaging"]
    web[apps/web] --> client
    admin[apps/admin] --> client
    merchant[apps/merchant] --> client
    api[apps/api] --> shared
    api --> messaging
    consumer[apps/analytics-consumer] --> messaging
    consumer --> shared
```

Dependencies only point **down**. `ui` never imports `client`; frontends never import Prisma or\
NestJS; the API never imports frontend code. Oxlint import-boundary rules enforce this\
([Oxlint](tooling/oxlint.md)).

## 2. Runtime topology

```mermaid
flowchart TD
    subgraph Browsers
      W[Web :3000]
      A[Admin :3001]
      M[Merchant :3003]
    end
    POS[POS till<br/>X-API-Key]
    W & A & M -->|httpOnly cookies<br/>X-Client-Type| API[NestJS API :8080<br/>Fastify]
    POS -->|API key| API
    API --> PG[(PostgreSQL 18<br/>row-level security)]
    API --> R[(Redis<br/>caches, rate limits, BullMQ)]
    API -->|outbox dispatcher| K[(Kafka)]
    K --> C[analytics-consumer] --> PG
    API -->|presigned upload / signed download| S[(Object storage<br/>local · S3 · Firebase)]
    W & A & M -.direct upload.-> S
    API -->|EMAIL_MODE=send| RS[Resend] -.delivery webhook.-> API
```

- **Cookies, not tokens in JavaScript.** Each frontend has its own cookie pair\
(`X-Client-Type: web | admin | merchant`), so a web login never grants admin access. The Next.js\
`proxy.ts` of each app refreshes an expiring session server-side on navigation\
([Token refresh](security/token-refresh.md)).
- **Files never pass through the API**: the browser uploads straight to storage with a short-lived\
ticket, then the API verifies and finalizes ([Object storage](storage/overview.md)).
- **Kafka is optional** and fed only through the transactional outbox; BullMQ (Redis) runs\
in-process jobs ([Messaging](messaging.md)).

## 3. Request lifecycle (API)

```mermaid
sequenceDiagram
    participant C as Client
    participant F as Fastify hooks/plugins
    participant G as Guards
    participant P as Zod pipes
    participant H as Controller → Service → Repository
    participant DB as PostgreSQL (RLS)
    participant I as Interceptors
    C->>F: request (cookies or Bearer / X-API-Key)
    F->>F: request context + correlation id, CORS, helmet, rate limit
    F->>G: auth (JWT / API key), mutation intent (CSRF), throttler, permissions / access decisions
    G->>P: validate params, query, body with the shared zod schema
    P->>H: typed input
    H->>DB: transaction with app.* RLS settings (user, tenant, store scope)
    DB-->>H: only rows the principal may see
    H-->>I: result
    I->>I: response contract parse, envelope { success, data, meta }, audit log row
    I-->>C: JSON (errors: { success:false, error:{code,message,details}, meta })
```

- **Validation:** `@ZodBody` / `@ZodQuery` / `@ZodParams` with schemas from `@workspace/shared`; the\
client validates with the same schemas ([API conventions](api/README.md)).
- **Responses:** `@ZodResponse` documents *and* enforces the response shape; Swagger and\
`docs/generated/openapi.json` are generated from it ([Response contracts](api/response-contracts.md)).
- **Errors:** one envelope from one global filter ([Errors](api/errors.md)).
- **Authorization:** permissions (role, grant, share, ownership), store scope, then PostgreSQL RLS as the\
last line of defence ([Authorization](authorization/overview.md),\
[Database security](security/database-security.md)).
- **Audit:** every state-changing request writes one append-only `AuditLog` row\
([ADR 025](../adr/025-global-http-audit-log.md)).

## 4. Who owns what

| Concern | Owner |
| --- | --- |
| Shape of every request/response | `packages/shared` (zod) |
| Path of every endpoint | `packages/shared/src/api-routes.ts` ([Routes](api/routes.md)) |
| Validation | Server always (authoritative); client with the same schema for UX |
| Authorization | API guards + services; RLS in PostgreSQL; frontend `can()` only hides UI |
| Persistence | Services call Prisma inside the RLS transaction; a repository only for an aggregate with invariants ([ADR 102](../adr/102-domain-model-only-where-there-are-invariants.md)); soft delete everywhere ([Database](database.md)) |
| Rendering | Next.js smart components fetch; `@workspace/ui` components only render props |
| Configuration | One zod env schema per app, parsed once at boot ([Configuration](configuration/api.md)) |

## 5. Tenancy

The **tenant** is the tenant. Merchant routes carry it in the URL (`/tenants/{tenantSlug}/…`);\
the API resolves the slug to a tenant the caller is an active member of, then every query\
runs in a transaction whose PostgreSQL settings name the user, tenant and store scope.\
`TENANCY_ENABLED=true` (the `.env.example` default, RewardHub's mode) runs multi-tenant with no default tenant; `TENANCY_ENABLED=false` runs single-tenant against `DEFAULT_TENANT_ID`. Details:\
[Tenancy and RLS](authorization/tenancy-and-rls.md), [switching modes](operations/switching-tenancy-mode.md) and [ADR 062](../adr/062-tenancy-modes-and-isolation.md).

## 6. API versioning

[ADR 094](../adr/094-per-endpoint-api-versioning.md) decides it; `packages/shared/src/contracts/versioning.ts` holds the\
constants: `API_VERSIONS` (every served version, oldest first), `API_VERSION` (the build's default), and the URL builders\
`apiPath()` and `apiDocsPath()` for clients and scripts.

- A version belongs to one endpoint, and a newer version inherits every route it does not replace. Business\
controllers are `@ApiController("/auth")`, served at each version's literal path (`/api/v1/auth`, `/api/v2/auth`);\
a handler that replaces an older one is marked `@SinceApiVersion("v2")`. Only `/`, `/health*`, `/version` and\
`POST /notifications/email-webhook` are unversioned (the webhook URL is registered at Resend and must not move).
- The lint rule `api/no-unversioned-controller` requires `@ApiController` for every other controller; an e2e drift\
test calls every `apiContract` leaf under `/api/v1` and fails on a 404.
- A client pins one version (`ApiClientConfig.apiVersion`, default `API_VERSION`); a direct call may override it\
(`ProcedureCallOptions.apiVersion`), which sends `Accept-version` and is marked `(override)` in the access log.
- `GET /version` lists every served version; a deprecated one's responses carry a `Sunset` header. Swagger serves one\
document per version (`/v1/docs`, `/v2/docs`).

## 7. Build and module resolution

- The API is bundled with **Rspack** (`pnpm dev` = watch + restart, `pnpm build` → `dist/main.js`);\
tsrs only type-checks it. Fastify replaced Express entirely.
- Next.js apps compile `@workspace/shared`, `client` and `ui` from source (`transpilePackages`); the\
API consumes the built `dist/` of `@workspace/shared` (Turbo builds it first).
- Turbo caches `build`, `lint` and `typecheck` — except every task of\
`@workspace/shared`, `@workspace/api-client` and `@kit/messaging`, which always run. `test`,\
`dev`, `db:*` and `deps:*` are never cached, and CI keeps no cache between runs\
([CI → Caching](operations/ci.md)).

## Related

[Dos and don'ts](dos-and-donts.md) · [Adding a feature](adding-a-feature.md) ·\
[Architecture decisions (ADRs)](../adr/README.md) · [Architecture overview](../architecture/overview.md)
