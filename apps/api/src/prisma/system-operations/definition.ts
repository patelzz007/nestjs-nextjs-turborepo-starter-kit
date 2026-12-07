import { Prisma } from "@prisma/client";
import { z } from "zod";

// How loudly each use is logged (`call` at info, `routine` at debug for a short-timer poller) is the kit's vocabulary.
import type { SystemOperationAuditLevel } from "@kit/database";
import { SystemOperationNameSchema } from "../../platform/application/system-operation-names";

// ============================================
// prisma/system-operations/definition.ts — the shape of one allowlisted system operation, and its builders
// ============================================
// Split out of the 1,192-line `system-operation.registry.ts` (plan item A-11): each bounded context now declares its
// own operations in `system-operations/<context>.ts`, built with these helpers, and the registry only composes them.
//
// Design (OOP / SOLID):
// - SRP: this module defines the vocabulary (roles, scopes, definitions); the context files list operations; the
//   registry composes and answers lookups.
// - OCP: a new operation is a new entry in its context's file; nothing here changes.
// - DIP: context files depend on these types, never on the registry, so there is no import cycle.

/**
 * PostgreSQL roles a system operation may run as. Every role is created in
 * prisma/security/roles.ts (NOLOGIN, NOBYPASSRLS — policies always apply), which
 * also holds its grants; both are generated into prisma/rls/01-roles.sql and 05-grants.sql.
 */
export const DatabaseRoleSchema = z.enum([
	/** The application role: DML on every table, filtered by RLS policies. */
	"app_runtime",
	/** Read-only role for cross-tenant schedulers: SELECT on `Tenant` (and what its policy reads) only. */
	"app_enumerator",
]);
export type DatabaseRole = z.output<typeof DatabaseRoleSchema>;

/** The closed set of allowlisted operation names. */
export const SystemOperationSchema = SystemOperationNameSchema;
export type SystemOperation = z.output<typeof SystemOperationSchema>;

/** A table a system operation's bypass may reach: a Prisma model name, so a typo does not compile. */
export type TableName = Prisma.ModelName;

/**
 * Which tables an operation's bypass reaches. PostgreSQL enforces it: every policy admits a system
 * operation through `app_rls_bypass_on('<its table>')`, generated from this registry into
 * prisma/rls/02-functions.sql (@kit/rls's buildSystemOperationScopesSql).
 */
export interface SystemOperationScope {
	readonly kind: "tables";
	readonly tables: readonly TableName[];
}

/** What an allowlisted operation is for, the role it runs as, the tables its bypass reaches, and how its use is logged. */
export interface SystemOperationDefinition {
	readonly description: string;
	readonly role: DatabaseRole;
	readonly scope: SystemOperationScope;
	readonly audit: SystemOperationAuditLevel;
}

/**
 * One context's operations: any subset of the allowlisted names, each with its definition.
 *
 * **How to use:** `export const X_SYSTEM_OPERATIONS = { "x.y": runtime(…) } satisfies SystemOperationGroup;` —
 * `satisfies` rejects a name that is not allowlisted and keeps the exact key set, so the registry's full `Record`
 * still fails to compile when any name has no definition.
 */
export type SystemOperationGroup = Partial<Record<SystemOperation, SystemOperationDefinition>>;

/**
 * The scope of an operation that reaches exactly `names`.
 *
 * **How to use:** `tables("User", "RefreshToken")`.
 * **Where to use:** the context files under `system-operations/`.
 * **Design:** a tiny factory (DRY) for the one scope kind there is.
 */
export function tables(...names: readonly TableName[]): SystemOperationScope {
	return { kind: "tables", tables: names };
}

/** An operation that runs no SQL under its own name: it exists so its job is audited as a system command. It bypasses nothing. */
export const NO_TABLES: SystemOperationScope = { kind: "tables", tables: [] };

/**
 * An operation run as the application role, each use logged at info level.
 *
 * **How to use:** `runtime("What it is for, and after which check", tables(…))`.
 * **Where to use:** almost every operation.
 * **Design:** a factory for the common case (DRY); {@link routinePoller} and {@link enumerator} are its variants.
 */
export function runtime(description: string, scope: SystemOperationScope): SystemOperationDefinition {
	return { description, role: "app_runtime", scope, audit: "call" };
}

/**
 * A background poller's operation: as {@link runtime}, its use logged at debug level (it runs every few seconds
 * whether or not there is work, and would flood the info log).
 *
 * **Where to use:** short-timer pollers only (outbox dispatch, monitors).
 * **Design:** a variant of {@link runtime} (OCP — the audit level is the only difference).
 */
export function routinePoller(description: string, scope: SystemOperationScope): SystemOperationDefinition {
	return { ...runtime(description, scope), audit: "routine" };
}

/**
 * An operation run as the read-only enumerator role (cross-tenant schedulers).
 *
 * **Where to use:** scheduler fan-out that only lists tenants.
 * **Design:** a variant of {@link runtime} with the narrower role (least privilege).
 */
export function enumerator(description: string, scope: SystemOperationScope): SystemOperationDefinition {
	return { description, role: "app_enumerator", scope, audit: "call" };
}

/**
 * The tables `seed.demo_dataset` writes: every Prisma model, because `db:check-seed-coverage` fails
 * unless each table holds seeded rows. A new model is seeded (and so listed) automatically.
 */
export const SEEDED_TABLES: readonly TableName[] = Object.values(Prisma.ModelName);
