# `@kit/database`

Row-level security plumbing for Postgres:

- **The RLS context:** async-local and fail-closed, and bound to the product's allowlist of RLS-bypassing system
  operations.
- **The session variables:** what the policies read (`app.current_user_id`, `app.current_tenant_id`,
  `app.rls_bypass`, …).
- **The pool:** `RlsPool` switches every checkout to the restricted runtime role, so a login that could bypass RLS
  never runs a query as itself.

|                         |                                                                       |
| ----------------------- | --------------------------------------------------------------------- |
| **Runtime**             | Node only (`node:async_hooks`, `pg`)                                  |
| **Licence**             | MIT. `"private": true` until the first publish (decision P4)          |
| **Dependencies**        | `@kit/core`; peers `pg`, `zod`                                        |
| **Forbidden consumers** | Frontend code (web, admin, merchant, mobile): lint refuses the import |

## Public exports

| Export                                                                 | What it does                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `defineRlsContext(registry)`                                           | The RLS context bound to the product's `SystemOperationRegistry` (default role, how a name is re-validated, the role each operation runs as). Returns the async-local `storage`, the `user` / `apiKey` / `anonymous` / `system` builders, `current()` (throws `MissingTenantContextError` outside a scope), `currentOrUnscoped()` and `runWithSystem()` |
| `rlsSessionVariables(context)`                                         | The session variables for a context; a missing user, tenant or key is `''` only here                                                                                                                                                                                                                                                                    |
| `RlsPool`                                                              | A `pg.Pool` whose every checkout runs `SET ROLE <runtimeRole>`; a connection that cannot be switched is destroyed                                                                                                                                                                                                                                       |
| `stampCheckout`, `deliverCheckout`, `applyRlsSession`, `checkoutError` | The pool's checkout steps, exported so another pool (or a test) can reuse them                                                                                                                                                                                                                                                                          |
| `DATABASE_CONNECT_TIMEOUT_MS`                                          | How long a checkout waits for a connection before failing (5 s)                                                                                                                                                                                                                                                                                         |
| `MissingTenantContextError`                                            | Database access outside any tenant or system scope                                                                                                                                                                                                                                                                                                      |

## Options

| Option                       | Where                | Meaning                                                               |
| ---------------------------- | -------------------- | --------------------------------------------------------------------- |
| `registry.defaultRole`       | `defineRlsContext`   | The role every non-system session runs as                             |
| `registry.parse(name)`       | `defineRlsContext`   | Re-validates an operation name; throws when it is not allowlisted     |
| `registry.roleOf(operation)` | `defineRlsContext`   | The role an operation runs as                                         |
| `runtimeRole`                | `new RlsPool({ … })` | The role every checkout switches to (normally `registry.defaultRole`) |

## Required models

None. The roles, policies and the functions that read the session variables are the product's (generated from its
security declarations).

## Transactions and repositories

| Export                                                                                                                                               | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TenantTransactionRunner`                                                                                                                            | Every transaction under RLS: `withTenantTransaction` (a tenant user with a purpose), `withRlsContext` (any scope), `withBoundSession` (the scope bound to the call) and `withSystemOperation` (an allowlisted bypass, audited). All session variables are stamped transaction-locally in one statement (`applySessionVariables`). The client is typed structurally (`$transaction`, `$executeRaw`), so Prisma's client fits with no cast. The product subclasses it to inject its client, request context and logger. |
| `BaseRepository`                                                                                                                                     | CRUD over one Prisma-shaped model delegate. Every write is one conditional statement (404 vs 409 told apart). Batches run in one transaction. Soft delete with an optional cascade. Generic over the product's root and transaction clients.                                                                                                                                                                                                                                                                          |
| `fetchListPage`, `fetchOffsetListPage`, `fetchSegmentedPage`, `defineKeyset`, `timestampIdKeyset`, `buildListOrder`, `toPrisma…Filter`, `fieldWhere` | Offset and keyset paging, and translation of the `@kit/core/contracts` list-query grammar into Prisma filters                                                                                                                                                                                                                                                                                                                                                                                                         |
| `ResourceNotFoundError`, `ConcurrentModificationError`, `InvalidListCursorError`, `CursorPaginationUnsupportedError`, `RepositoryMisconfiguredError` | The persistence failures, as `@kit/core` application errors                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `minorUnitsToNumber`                                                                                                                                 | A `BIGINT` money amount as a JSON-safe number, refusing one that would round                                                                                                                                                                                                                                                                                                                                                                                                                                          |

## NestJS (`@kit/database/nest`)

| Export | What it does |
| --- | --- |
| `RlsScopeInterceptor<TContext>` | Runs every handler (and its whole Observable) inside the RLS context the product's scope builds for the request, so no query escapes its scope |
| `RequestRlsScope<TContext>` | The port the product implements: which RLS context a request runs under (user, API key, anonymous) |

NestJS and `rxjs` are optional peers: only this entry needs them.

## What stays in the product

- The system-operation registry, roles and policies.
- `isUniqueViolationOf`, which reads Prisma's own error class.
- The Prisma unit of work, which maps the product's actor onto the RLS context.
- The schema-specific repositories.

The product binds the generics once (`RepositoryDb`, `PrismaBaseRepository`, `TenantTransactionService`).

## Tests

Unit tests in `__tests__/`, at 100% on all four coverage metrics (R11).
