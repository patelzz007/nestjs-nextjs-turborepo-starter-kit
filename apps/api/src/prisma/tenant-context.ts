import type { SystemDatabaseContext as KitSystemDatabaseContext, TenantDatabaseContext as KitTenantDatabaseContext } from "@kit/database";

import type { SystemOperation } from "./system-operation.registry";

/** Tenant database session context — set transaction-locally in PostgreSQL. */
export type TenantDatabaseContext = KitTenantDatabaseContext;

/**
 * Allowlisted system operation bypassing tenant scope, bound to this product's registry. There is deliberately no
 * correlation id here: `TenantTransactionService` takes it from the request context (ADR 017).
 */
export type SystemDatabaseContext = KitSystemDatabaseContext<SystemOperation>;
