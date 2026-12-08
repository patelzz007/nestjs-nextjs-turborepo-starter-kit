# Bounded contexts

Each context under `src/contexts/` follows the same layout. Create only the folders the context uses.

```text
contexts/<context>/
  <context>.module.ts
  public-api.ts
  domain/            aggregates, entities, value objects, events, errors, policies, repository interfaces
  application/       application services (simple CRUD) or commands/queries
  infrastructure/    Prisma repositories, scope factory, adapters
  presentation/http/ controllers
```

Other contexts import only `public-api.ts`.

## References

- Simple path, the golden CRUD example (2026-12-08): `contexts/catalog/`. Product and sample-category. The controller injects a use-case port (`application/services/*.application-service.ts`, an abstract class that is also the injection token); the Prisma adapter (`infrastructure/persistence/prisma-*.service.ts`) implements it and runs every method in `PlatformTransactions` (one shared RLS transaction helper, no per-context unit of work, scope, factory or token) under `catalog.product_catalog.read` / `catalog.product_catalog.write`, because those tables are bypass-only. Row ↔ contract mapping and the list whitelist live in `infrastructure/persistence/*.prisma.ts`.
- CQRS path: `contexts/rewards/domain/aggregates/reward.aggregate.ts` and `application/commands/auto-publish-due-rewards/`. The auto-publish job dispatches `AutoPublishDueRewardsCommand` through `SystemCommandDispatcher`.

Which path to use is the decision tree in `rules/23-quick-reference-decision-trees.md`.
