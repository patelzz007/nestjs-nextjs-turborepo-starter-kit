import { z } from "zod";

// ============================================
// Names the security generator (prisma/security) and the boot proof (runtime-role-proof.ts) share
// ============================================
// The generator writes the database's security; the boot proof checks the applied result before the API
// serves. Both need the same names, and the production program (src/) cannot import prisma/security, so the
// names live here and prisma/security imports them: one spelling, nothing to drift.

/**
 * Every PostgreSQL role the application uses (prisma/security/roles.ts says what each may touch). Each is
 * NOLOGIN and NOBYPASSRLS, reached by `SET ROLE` from a login: row-level security always applies to it.
 */
export const DatabaseRoleNameSchema = z.enum(["app_runtime", "app_enumerator", "app_retention", "app_erasure", "analytics_consumer", "app_backup"]);
export type DatabaseRoleName = z.output<typeof DatabaseRoleNameSchema>;

/** Every role the application uses, in declaration order. */
export const DATABASE_ROLE_NAMES: readonly DatabaseRoleName[] = DatabaseRoleNameSchema.options;

/**
 * A table's RESTRICTIVE tenant boundary policy (ADR 098): the table in snake case, then `_tenant_boundary`
 * (`WebhookEndpoint` → `webhook_endpoint_tenant_boundary`).
 */
export function tenantBoundaryPolicyName(table: string): string {
	const snake = table.replace(/(?<lower>[a-z0-9])(?<upper>[A-Z])/g, "$<lower>_$<upper>").toLowerCase();
	return `${snake}_tenant_boundary`;
}

/**
 * Tenant tables declared exempt from the boundary in prisma/security/tenant-boundaries.ts. The boot proof
 * requires a boundary on every other tenant table; a test keeps this list equal to the declarations.
 */
export const TENANT_BOUNDARY_EXEMPT_TABLES: readonly string[] = [];

/** The table whose tenant is its own `id` (it carries a boundary on `id`, not `tenantId`). */
export const TENANT_TABLE = "Tenant";

/** Privileges row-level security never filters (TRUNCATE empties a table whatever the policies say): no application role may hold one. */
export const UNFILTERED_PRIVILEGES: readonly string[] = ["TRUNCATE", "REFERENCES", "TRIGGER"];
