import type { Prisma } from "@prisma/client";

import type { SystemDatabaseContext } from "./tenant-context";

/**
 * Runs work in one transaction under an allowlisted system operation (role + RLS bypass enforced by PostgreSQL).
 * `TenantTransactionService` implements it; an adapter that only needs this one method injects
 * `@Inject(TenantTransactionService)` typed as this interface, so it depends on what it calls (Interface Segregation)
 * and a spec can hand it any runner.
 */
export interface SystemOperationRunner {
	withSystemOperation<TResult>(context: SystemDatabaseContext, work: (tx: Prisma.TransactionClient) => Promise<TResult>): Promise<TResult>;
}
