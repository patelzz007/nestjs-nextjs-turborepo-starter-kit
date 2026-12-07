---
"@kit/database": minor
"@kit/core": minor
---

`@kit/database` gains:
- `TenantTransactionRunner`: tenant, RLS-scope, bound-session and system-operation transactions with transaction-local session variables and the audit line.
- `BaseRepository`: race-safe CRUD, batches and cascade soft deletes, generic over the root and transaction clients.
- The list pager, the keyset cursor, the list-order builder and the Prisma filter translators.
- The persistence errors and `minorUnitsToNumber`.

`@kit/core/contracts` gains `PaginationSchema` and `buildOffsetPaginationMeta`. All of this moved from the API and `@workspace/shared`.
