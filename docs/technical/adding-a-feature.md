---
title: Adding a feature
description: The end-to-end checklist for a new feature — contract, database, RLS, policy, repository, service, controller, client, UI, seed, tests, docs — using the sample category module as the template.
order: 19
author: Platform Team
category: Engineering
date: 1791072000000
lastUpdated: 1791072000000
editedAt: 1795628220000
coverImage: /images/covers/technical/adding-a-feature.webp
tags:
  - guide
  - development
  - workflow
---

The process (scoping, ownership, the plan you write *before* coding) is\
`rules/15-feature-development-process.md`. The\
copy-the-shape example of every layer is\
`rules/24-golden-reference-implementations.md`.\
The live template in this repo is the **catalog** context (sample categories and products): contract\
`packages/shared/src/contexts/catalog/schemas/sample-category.ts` (routes and contract leaves beside it in\
`packages/shared/src/contexts/catalog/`), API `apps/api/src/contexts/catalog/`, admin pages\
`apps/admin/app/(panel)/catalog/categories/`. It is plain CRUD, so it has no domain layer, no repository and no command\
bus (ADR 101, ADR 102).

```mermaid
flowchart TD
    A[1 Contract<br/>packages/shared] --> B[2 Schema + migration<br/>+ RLS + seed]
    B --> C[3 Permissions<br/>+ policies]
    C --> D[4 Controller → Service<br/>→ Prisma]
    D --> E[5 Client leaf<br/>packages/client]
    E --> F[6 UI<br/>smart page + dumb components]
    F --> G[7 Tests, OpenAPI,<br/>API reference, docs]
```

## Checklist

1. **Contract** (`packages/shared`)

   - Zod schemas for inputs and the response in `src/contexts/<context>/schemas/` (no `z.any`, explicit\
   limits, list queries through the list-query helpers).
   - Path(s) and contract leaf in `src/contexts/<context>/routes.ts` and `contract.ts` (catalog shows both).
2. **Database** (`apps/api/prisma`)

   - Model in `schema.prisma` with `isDeleted` / `deletedAt` / `deletedBy`, epoch-ms timestamps,\
   indexes for every filter and sort; `pnpm db:migrate:create --name <change>` ([Database](database.md)).
   - RLS: manifest entry in `prisma/security/manifest-index.ts` and policies in `prisma/security/table-policies.ts`\
   ([Adding a table](database/adding-a-table.md)); `pnpm --filter @workspace/api db:security`, then\
   `pnpm tools db:check-rls-manifest`.
   - Seed rows for every new table and column (`db:check-seed-coverage` fails otherwise).
3. **Authorization**

   - New permission(s) in `packages/shared/src/authorization/permission.ts` and the seed's permission\
   catalog; merchant features use `MERCHANT_CAPABILITY`.
   - Record-dependent rules via `@Authorize` / the kernel ([recipes](authorization/recipes.md)).
4. **API** (`apps/api/src/contexts/<context>/` — `application`, `infrastructure`, `presentation`; `domain` only when
   there are invariants, ADR 102)

   - Service: an abstract class in `application/services/` (the contract and the injection token) and its Prisma
   implementation in `infrastructure/persistence/`, which runs every method inside the RLS transaction
   (`PlatformTransactions`) with explicit soft delete, optimistic locking (404 vs 409) and all-or-nothing batches;
   lists call `fetchListPage` with a `*.prisma.ts` whitelist ([List queries](api/list-queries.md)). There is no base
   repository and no command bus: the controller calls the service directly (ADR 101). Copy
   `prisma-product.service.ts` and `product.prisma.ts`.
   - An aggregate with real rules (state machine, counters, compare-and-set) instead gets `domain/` and a plain
   repository class; copy the rewards context's `prisma-reward.repository.ts`.
   - Controller (`@ApiController(...)`, `@ZodBody`/`@ZodQuery`/`@ZodParams`, `@ZodResponse`, permission decorators).
   - Side effects that other systems need → outbox event in the same transaction ([Messaging](messaging.md)).
5. **Client** — nothing to write for most routes: the router is built from the contract (`routerFromContract` in\
`packages/api-client/src/router.ts`, re-exported by `@workspace/client/lib/api/endpoints`), so the new leaf is already\
`api.<context>.<leaf>`. Add an override only when its query should share a cache scope with others ([routes](api/routes.md#4-adding-an-endpoint)).
6. **UI** — page (smart) under the right app, presentational pieces in `@workspace/ui` if reusable,\
menu entry in the app's sidebar JSON with its authorization requirement, `can()` mirroring the API.
7. **Tests** — unit tests for every function, controller/service specs, e2e for authorization, RLS\
and the happy path (rules/11).
8. **Generated artifacts and docs**

   - `pnpm --filter @workspace/api openapi:export` (commits `docs/generated/openapi.json`).
   - Capture samples for the new endpoints (`apps/docs/scripts/capture-api-samples.mjs`) and run\
   `pnpm tools docs:api` ([how](api/README.md)).
   - User-guide page if operators see it; ADR if you made an architectural decision.
9. **Gate** — the completion gate in `AGENTS.md` ("Completion gate"), after your last edit.

## Resetting your database during development

```bash
pnpm db:reset      # drops everything, migrations, generate, RLS, seed
```

Stop `pnpm dev` first so workers are not writing while RLS is re-applied.
