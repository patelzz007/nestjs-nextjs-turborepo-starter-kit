import {
	assertDeleteMatchesWrite,
	buildSystemOperationScopesSql,
	PolicyDeclarationError,
	renderFunctions as kitRenderFunctions,
	renderGrants as kitRenderGrants,
	renderPolicies as kitRenderPolicies,
	renderPolicyStatement,
	renderRoles as kitRenderRoles,
	renderTriggers as kitRenderTriggers,
	type GeneratedFile,
	type GeneratorLayout,
	type PolicyClauses,
	type ResolvedTenantBoundary,
	type RoleSet,
	type ScopedOperations,
} from "@kit/rls";

import { DATABASE_ROLES, DatabaseRoleNameSchema, type DatabaseRole, type DatabaseRoleName } from "../roles";
import { TABLE_POLICIES, type PolicyRule, type PolicyDeclaration, type TableSpecificRule } from "../table-policies";
import { SECURITY_TRIGGERS, type SecurityTrigger } from "../triggers";
import { BUILDING_BLOCK_FUNCTIONS, PRIMITIVE_FUNCTIONS } from "./functions";
import { assertRuleInputs, POLICY_RULES } from "./policy-rules";
import type { SecurityFunction } from "./security-function";
import { TABLE_SPECIFIC_RULES } from "./table-specific-rules";
import { renderSecurityManifest, SECURITY_MANIFEST_PATH } from "./manifest";
import { planTenantBoundaries, renderTenantBoundary, tenantBoundaryName } from "./tenant-boundary";

/**
 * The security SQL generator: turns the TypeScript in prisma/security (roles.ts, triggers.ts,
 * table-policies.ts, the function building blocks and the system-operation registry) into the five files
 * of prisma/rls, which `db:apply-security` runs in this order, each in one transaction:
 *
 *   01-roles.sql      the roles, and which of them the applying login may SET ROLE to
 *   02-functions.sql  every helper function (the access model the policies call) and trigger function
 *   03-triggers.sql   the hand-picked triggers (capture and row-audit triggers are planned at apply time)
 *   04-policies.sql   RLS enabled and forced on every table, and every policy
 *   05-grants.sql     each role's privileges (apply.ts appends the withheld app_runtime REVOKEs)
 *
 * The rendering is `@kit/rls`'s; this file binds it to the product's declarations. The output is deterministic:
 * the same input always gives byte-for-byte the same files, so a stale committed file is a test failure.
 */

/** What the generator reads besides the TypeScript in prisma/security. */
export interface SecurityInputs {
	/** The system-operation registry's table scopes (src/prisma/system-operation.registry.ts). */
	readonly operations: ScopedOperations;
	/** Every table of the Prisma schema: a declaration naming any other table is rejected. */
	readonly knownTables: ReadonlySet<string>;
	readonly tablePolicies?: Readonly<Record<string, readonly PolicyDeclaration[]>>;
	readonly roles?: Readonly<Record<DatabaseRoleName, DatabaseRole>>;
	readonly triggers?: readonly SecurityTrigger[];
	/** Each tenant table's boundary; left out, planned from tenant-boundaries.ts and the policies. */
	readonly tenantBoundaries?: readonly ResolvedTenantBoundary[];
	/** Tables whose `tenantId` may be NULL (a platform-wide row): their derived boundary lets such a row through. */
	readonly platformRowTables?: ReadonlySet<string>;
}

export const ROLES_SQL_PATH = "prisma/rls/01-roles.sql";
export const FUNCTIONS_SQL_PATH = "prisma/rls/02-functions.sql";
export const TRIGGERS_SQL_PATH = "prisma/rls/03-triggers.sql";
export const POLICIES_SQL_PATH = "prisma/rls/04-policies.sql";
export const GRANTS_SQL_PATH = "prisma/rls/05-grants.sql";

/** The generated files in apply order. */
export const GENERATED_SQL_PATHS: readonly string[] = [ROLES_SQL_PATH, FUNCTIONS_SQL_PATH, TRIGGERS_SQL_PATH, POLICIES_SQL_PATH, GRANTS_SQL_PATH];

/** Where the declarations live, in every generated file's header. */
export const SECURITY_LAYOUT: GeneratorLayout = {
	source: "prisma/security",
	regenerate: "Change the TypeScript in apps/api/prisma/security, then run: pnpm --filter @workspace/api db:generate-security",
};

/** The session setting `db:apply-security` turns on when undeclared policies may be dropped (apply.ts). */
export const ALLOW_POLICY_DROPS_SETTING = "app.allow_policy_drops";

function roleSet(roles: Readonly<Record<DatabaseRoleName, DatabaseRole>>): RoleSet<DatabaseRoleName> {
	return { order: DatabaseRoleNameSchema.options, roles };
}

export function renderRoles(roles: Readonly<Record<DatabaseRoleName, DatabaseRole>>): string {
	return kitRenderRoles(SECURITY_LAYOUT, ROLES_SQL_PATH, roleSet(roles));
}

/** Every function, in definition order: the primitives, the registry's scope function, then the building blocks. */
export function allFunctions(operations: ScopedOperations, knownTables: ReadonlySet<string>): SecurityFunction[] {
	const scopes: SecurityFunction = {
		name: "app_rls_bypass_on",
		signature: "app_rls_bypass_on(text)",
		description:
			"The scoped system-operation bypass (ADR 012), rendered from src/prisma/system-operation.registry.ts: true only when the session runs an allowlisted operation whose scope lists the table.",
		definition: buildSystemOperationScopesSql(operations, knownTables),
	};
	return [...PRIMITIVE_FUNCTIONS, scopes, ...BUILDING_BLOCK_FUNCTIONS];
}

export function renderFunctions(functions: readonly SecurityFunction[]): string {
	return kitRenderFunctions(SECURITY_LAYOUT, FUNCTIONS_SQL_PATH, functions);
}

export function renderTriggers(triggers: readonly SecurityTrigger[], knownTables: ReadonlySet<string>): string {
	return kitRenderTriggers(SECURITY_LAYOUT, TRIGGERS_SQL_PATH, triggers, knownTables);
}

function isTableSpecificRule(rule: PolicyRule | TableSpecificRule): rule is TableSpecificRule {
	return Object.hasOwn(TABLE_SPECIFIC_RULES, rule);
}

/** The clauses of one declared policy, after checking its rule's inputs (or its table, for a one-off rule). */
export function clausesOf(table: string, policy: PolicyDeclaration): PolicyClauses {
	const { rule } = policy;
	if (isTableSpecificRule(rule)) {
		const definition = TABLE_SPECIFIC_RULES[rule];
		if (definition.table !== table) {
			throw new PolicyDeclarationError(`${table}.${policy.name}: rule "${rule}" belongs to ${definition.table}`);
		}
		return assertDeleteMatchesWrite(table, policy, definition.clauses);
	}
	const definition = POLICY_RULES[rule];
	assertRuleInputs(table, policy, definition.requires);
	return assertDeleteMatchesWrite(table, policy, definition.render(table, policy));
}

export function renderPolicy(table: string, policy: PolicyDeclaration): string {
	return renderPolicyStatement(table, policy, clausesOf(table, policy));
}

export function renderPolicies(
	tables: Readonly<Record<string, readonly PolicyDeclaration[]>>,
	knownTables: ReadonlySet<string>,
	boundaries: readonly ResolvedTenantBoundary[] = [],
): string {
	const boundaryOf = new Map(boundaries.map((boundary: ResolvedTenantBoundary): [string, ResolvedTenantBoundary] => [boundary.table, boundary]));
	return kitRenderPolicies({
		layout: SECURITY_LAYOUT,
		path: POLICIES_SQL_PATH,
		tables,
		knownTables,
		clausesOf,
		boundaries: boundaries.map((boundary: ResolvedTenantBoundary) => ({ table: boundary.table, name: tenantBoundaryName(boundary.table) })),
		renderBoundary: (table: string): string | undefined => {
			const boundary = boundaryOf.get(table);
			return boundary === undefined ? undefined : renderTenantBoundary(boundary);
		},
		dropsSetting: ALLOW_POLICY_DROPS_SETTING,
	});
}

export function renderGrants(roles: Readonly<Record<DatabaseRoleName, DatabaseRole>>, functions: readonly SecurityFunction[], knownTables: ReadonlySet<string>): string {
	return kitRenderGrants(SECURITY_LAYOUT, GRANTS_SQL_PATH, roleSet(roles), functions, knownTables);
}

/** Each tenant table's boundary for `inputs`; a caller passing its own (smaller) policy list gets its tables' only. */
function boundariesOf(inputs: SecurityInputs): readonly ResolvedTenantBoundary[] {
	const tables = inputs.tablePolicies ?? TABLE_POLICIES;
	return (
		inputs.tenantBoundaries ??
		planTenantBoundaries(tables, inputs.platformRowTables ?? new Set<string>()).boundaries.filter((boundary: ResolvedTenantBoundary): boolean =>
			Object.hasOwn(tables, boundary.table),
		)
	);
}

/** Everything `db:generate-security` writes: the five SQL files in apply order, then prisma/rls/manifest.json. */
export function renderSecurityArtifacts(inputs: SecurityInputs): GeneratedFile[] {
	return [...renderSecurityFiles(inputs), { path: SECURITY_MANIFEST_PATH, sql: renderSecurityManifest(boundariesOf(inputs)) }];
}

/** The five generated files, in apply order. Throws on any declaration it cannot turn into safe SQL. */
export function renderSecurityFiles(inputs: SecurityInputs): GeneratedFile[] {
	const tables = inputs.tablePolicies ?? TABLE_POLICIES;
	const roles = inputs.roles ?? DATABASE_ROLES;
	const functions = allFunctions(inputs.operations, inputs.knownTables);
	const boundaries = boundariesOf(inputs);
	return [
		{ path: ROLES_SQL_PATH, sql: renderRoles(roles) },
		{ path: FUNCTIONS_SQL_PATH, sql: renderFunctions(functions) },
		{ path: TRIGGERS_SQL_PATH, sql: renderTriggers(inputs.triggers ?? SECURITY_TRIGGERS, inputs.knownTables) },
		{ path: POLICIES_SQL_PATH, sql: renderPolicies(tables, inputs.knownTables, boundaries) },
		{ path: GRANTS_SQL_PATH, sql: renderGrants(roles, functions, inputs.knownTables) },
	];
}
