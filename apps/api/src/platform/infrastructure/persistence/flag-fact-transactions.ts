import type { SystemOperationRunner } from "../../../prisma/system-operation-runner";

/**
 * What a context's feature flag fact source needs from `TenantTransactionService` (ADR 087): one short read under its
 * own named system operation. Kept in the platform so identity, tenancy and the flags context describe it once.
 */
export type FlagFactTransactions = SystemOperationRunner;
