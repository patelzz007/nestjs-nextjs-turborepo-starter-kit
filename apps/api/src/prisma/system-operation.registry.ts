// ============================================
// prisma/system-operation.registry.ts — THE allowlist of RLS-bypassing work
// ============================================
// ADR 012. A system operation is the ONLY way code obtains `app.rls_bypass`.
// Each entry names exactly ONE purpose (never "provisioning" for anything
// that touches a tenant) and the PostgreSQL role it runs as:
//
//   - `withSystemOperation` (tenant-transaction.service.ts) and the pool
//     checkout (rls-pool.ts) both switch to `role` with `SET ROLE` — the
//     role is enforced by PostgreSQL, not just documented here;
//   - the operation name is written to `app.system_operation`, and
//     `app_rls_bypass()` (prisma/security/generator/functions/session.ts) refuses a bypass
//     that does not name its operation;
//   - every use is recorded: a structured `rls.system_operation` log line and,
//     inside an HTTP request, the request's audit entry (`systemOperations`).
//     A `routine` operation — a background poller that runs every few seconds
//     whether or not there is work — writes that line at debug level instead of
//     info, so the info log stays readable; it is still recorded.
//
// Each entry also declares the tables its bypass reaches (`scope`): every RLS
// policy admits a system operation only through `app_rls_bypass_on('<table>')`,
// generated from this registry (@kit/rls's buildSystemOperationScopesSql), so an
// operation can read and write exactly the tables listed here.
//
// Plan item A-11: the entries live with their owning context in `system-operations/<context>.ts`; this file
// composes them (the full `Record` below still fails to compile when a name has no definition) and answers lookups.
// Design: SRP (each context owns its list; the registry only composes), OCP (a new operation touches one context
// file), DIP (context files depend on `system-operations/definition.ts`, never on this registry — no cycle).
//
// Adding a name: add it to `SystemOperationNameSchema` (platform/application) AND to its context's file in
// `system-operations/`, give it the narrowest role and table set that work, run `pnpm db:security`,
// and document it in docs/technical/authorization/tenancy-and-rls.md §3.1.

import { AUTHORIZATION_SYSTEM_OPERATIONS } from "./system-operations/authorization";
import {
	DatabaseRoleSchema,
	SystemOperationSchema,
	type DatabaseRole,
	type SystemOperation,
	type SystemOperationDefinition,
	type SystemOperationScope,
	type TableName,
} from "./system-operations/definition";
import { FEATURE_FLAGS_SYSTEM_OPERATIONS } from "./system-operations/feature-flags";
import { FILES_SYSTEM_OPERATIONS } from "./system-operations/files";
import { IDENTITY_SYSTEM_OPERATIONS } from "./system-operations/identity";
import { INTEGRATIONS_SYSTEM_OPERATIONS } from "./system-operations/integrations";
import { KANBAN_SYSTEM_OPERATIONS } from "./system-operations/kanban";
import { NOTIFICATIONS_SYSTEM_OPERATIONS } from "./system-operations/notifications";
import { OPERATIONS_SYSTEM_OPERATIONS } from "./system-operations/operations";
import { PLATFORM_SYSTEM_OPERATIONS } from "./system-operations/platform";
import { REWARDS_SYSTEM_OPERATIONS } from "./system-operations/rewards";
import { TENANCY_SYSTEM_OPERATIONS } from "./system-operations/tenancy";

export { DatabaseRoleSchema, SystemOperationSchema };
export type { DatabaseRole, SystemOperation, SystemOperationDefinition, SystemOperationScope, TableName };

/** The role every non-system (user, anonymous) database session runs as. */
export const DEFAULT_DATABASE_ROLE: DatabaseRole = "app_runtime";

/**
 * Every context's operation list, in one place. The registry spec proves no name appears in two lists (a duplicate
 * would silently replace the first definition) and that together they cover every allowlisted name.
 */
export const SYSTEM_OPERATION_GROUPS = {
	platform: PLATFORM_SYSTEM_OPERATIONS,
	identity: IDENTITY_SYSTEM_OPERATIONS,
	tenancy: TENANCY_SYSTEM_OPERATIONS,
	authorization: AUTHORIZATION_SYSTEM_OPERATIONS,
	operations: OPERATIONS_SYSTEM_OPERATIONS,
	notifications: NOTIFICATIONS_SYSTEM_OPERATIONS,
	rewards: REWARDS_SYSTEM_OPERATIONS,
	files: FILES_SYSTEM_OPERATIONS,
	kanban: KANBAN_SYSTEM_OPERATIONS,
	featureFlags: FEATURE_FLAGS_SYSTEM_OPERATIONS,
	integrations: INTEGRATIONS_SYSTEM_OPERATIONS,
};

/** Definition of every allowlisted operation — `Record` makes a missing entry a compile error. */
export const SYSTEM_OPERATIONS: Readonly<Record<SystemOperation, SystemOperationDefinition>> = {
	...PLATFORM_SYSTEM_OPERATIONS,
	...IDENTITY_SYSTEM_OPERATIONS,
	...TENANCY_SYSTEM_OPERATIONS,
	...AUTHORIZATION_SYSTEM_OPERATIONS,
	...OPERATIONS_SYSTEM_OPERATIONS,
	...NOTIFICATIONS_SYSTEM_OPERATIONS,
	...REWARDS_SYSTEM_OPERATIONS,
	...FILES_SYSTEM_OPERATIONS,
	...KANBAN_SYSTEM_OPERATIONS,
	...FEATURE_FLAGS_SYSTEM_OPERATIONS,
	...INTEGRATIONS_SYSTEM_OPERATIONS,
};

/** True when `name` is an allowlisted operation. */
export function isAllowlistedSystemOperation(name: string): boolean {
	return SystemOperationSchema.safeParse(name).success;
}

/** Thrown when code asks for a bypass under a name that is not allowlisted. */
export class SystemOperationNotAllowlistedError extends Error {
	public constructor(public readonly operation: string) {
		super(`System operation not allowlisted: ${operation}`);
		this.name = "SystemOperationNotAllowlistedError";
	}
}

/** Parse an operation name from configuration or another untyped source; throws when it is not allowlisted. */
export function parseSystemOperation(name: string): SystemOperation {
	const parsed = SystemOperationSchema.safeParse(name);
	if (!parsed.success) {
		throw new SystemOperationNotAllowlistedError(name);
	}
	return parsed.data;
}

/** The definition (role, description, table scope) of an allowlisted operation. */
export function systemOperationDefinition(operation: SystemOperation): SystemOperationDefinition {
	return SYSTEM_OPERATIONS[operation];
}
