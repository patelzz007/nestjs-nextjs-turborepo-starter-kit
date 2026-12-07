import { Inject, Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { z } from "zod";

import { DEFAULT_DATABASE_ROLE, type DatabaseRole } from "../../../prisma/system-operation.registry";
import { PrismaService } from "../../../prisma/prisma.service";
import {
	DATABASE_ROLE_NAMES,
	DatabaseRoleNameSchema,
	TENANT_BOUNDARY_EXEMPT_TABLES,
	TENANT_TABLE,
	tenantBoundaryPolicyName,
	UNFILTERED_PRIVILEGES,
	type DatabaseRoleName,
} from "./database-security-names";
import type { ModuleHealthIndicator, ModuleHealthReport } from "@kit/health";

// ============================================
// Runtime-role proof (multi-tenancy plan D9, MT-53)
// ============================================
// Tenant isolation rests on two database facts the application cannot see from its own code:
//   1. the role every request runs as (`app_runtime`) can never bypass row-level security, and
//   2. every table forces RLS, so even its owner (the migration login) is filtered by the policies.
// This proof reads both from the catalog at boot — the API refuses to start when either is false —
// and again on every readiness probe, so a later `ALTER ROLE … BYPASSRLS` or `NO FORCE` takes the
// instance out of rotation. The same check runs in CI (DB-006, e2e/rls/runtime-role.e2e-spec.ts).
//
// It also checks what could undo row-level security without touching a policy (tenant isolation plan B.1–B.4):
//   B.1 none of the application's roles is a member of another role (SET ROLE to it would escape the policies),
//   B.2 none of them owns an application table (an owner can DISABLE ROW LEVEL SECURITY),
//   B.3 none of them holds TRUNCATE, REFERENCES or TRIGGER (row-level security does not filter them),
//   B.4 every tenant table has its RESTRICTIVE tenant boundary (ADR 098).
// The Go security doctor (apps/security-doctor) checks the same four on a deployed database; a parity test
// keeps the two in step.

/** One `pg_roles` row of a role the API switches to. */
export interface RuntimeRoleFacts {
	readonly role: DatabaseRole;
	readonly exists: boolean;
	readonly isSuperuser: boolean;
	readonly bypassesRls: boolean;
}

/** One `pg_class` row of an application table. */
export interface TableRlsFacts {
	readonly table: string;
	readonly exists: boolean;
	readonly rlsEnabled: boolean;
	readonly rlsForced: boolean;
}

/** B.1: a role one of the application's roles is a member of, directly or through other memberships. */
export interface RoleReachFacts {
	readonly role: DatabaseRoleName;
	readonly reached: string;
	readonly isSuperuser: boolean;
	readonly bypassesRls: boolean;
	readonly ownsTables: boolean;
}

/** B.2: an application table one of the application's roles owns. */
export interface TableOwnerFacts {
	readonly table: string;
	readonly owner: DatabaseRoleName;
}

/** B.3: a privilege row-level security does not filter, granted to one of the application's roles. */
export interface UnfilteredPrivilegeFacts {
	readonly table: string;
	readonly role: DatabaseRoleName;
	readonly privilege: string;
}

/** B.4: a tenant table, and whether its RESTRICTIVE tenant boundary policy is in place. */
export interface TenantBoundaryFacts {
	readonly table: string;
	readonly present: boolean;
}

/** Everything the proof needs, read from the catalog. */
export interface RuntimeRoleProofFacts {
	readonly role: RuntimeRoleFacts;
	readonly tables: readonly TableRlsFacts[];
	readonly memberships: readonly RoleReachFacts[];
	readonly ownedTables: readonly TableOwnerFacts[];
	readonly unfilteredPrivileges: readonly UnfilteredPrivilegeFacts[];
	readonly tenantBoundaries: readonly TenantBoundaryFacts[];
}

/** One broken guarantee, named so the operator can fix it. */
export interface RuntimeRoleProofFailure {
	readonly subject: string;
	readonly problem: string;
}

/** Every table the API owns: the Prisma models, whose names are the table names (no `@map`). */
export const APPLICATION_TABLES: readonly string[] = Object.values(Prisma.ModelName);

/** The broken guarantees in `facts`; empty when tenant isolation holds. */
export function evaluateRuntimeRoleProof(facts: RuntimeRoleProofFacts): readonly RuntimeRoleProofFailure[] {
	const failures: RuntimeRoleProofFailure[] = [];
	const { role } = facts;
	if (!role.exists) {
		failures.push({ subject: `role ${role.role}`, problem: "does not exist (run pnpm tools db:apply-security)" });
	}
	if (role.isSuperuser) {
		failures.push({ subject: `role ${role.role}`, problem: "is SUPERUSER, which ignores every RLS policy" });
	}
	if (role.bypassesRls) {
		failures.push({ subject: `role ${role.role}`, problem: "has BYPASSRLS, which ignores every RLS policy" });
	}
	for (const table of facts.tables) {
		if (!table.exists) {
			failures.push({ subject: `table ${table.table}`, problem: "does not exist (migrations not applied)" });
			continue;
		}
		if (!table.rlsEnabled) {
			failures.push({ subject: `table ${table.table}`, problem: "does not ENABLE ROW LEVEL SECURITY" });
		}
		if (!table.rlsForced) {
			failures.push({ subject: `table ${table.table}`, problem: "does not FORCE ROW LEVEL SECURITY, so its owner bypasses every policy" });
		}
	}
	failures.push(...membershipFailures(facts.memberships));
	for (const owned of facts.ownedTables) {
		failures.push({ subject: `table ${owned.table}`, problem: `is owned by ${owned.owner}, which could DISABLE ROW LEVEL SECURITY on it` });
	}
	for (const grant of facts.unfilteredPrivileges) {
		failures.push({ subject: `role ${grant.role}`, problem: `holds ${grant.privilege} on ${grant.table}, which row-level security does not filter` });
	}
	for (const boundary of facts.tenantBoundaries) {
		if (!boundary.present) {
			failures.push({
				subject: `table ${boundary.table}`,
				problem: `has no RESTRICTIVE ${tenantBoundaryPolicyName(boundary.table)} policy (run pnpm tools db:apply-security)`,
			});
		}
	}
	return failures;
}

/**
 * B.1: the application's roles are members of nothing. `SET ROLE` to a role it belongs to would escape every
 * policy without any attribute on the role itself, so a membership is named, and why it is worse when it is.
 */
function membershipFailures(memberships: readonly RoleReachFacts[]): readonly RuntimeRoleProofFailure[] {
	return memberships.map((membership: RoleReachFacts): RuntimeRoleProofFailure => {
		const powers = [
			...(membership.isSuperuser ? ["SUPERUSER"] : []),
			...(membership.bypassesRls ? ["BYPASSRLS"] : []),
			...(membership.ownsTables ? ["owns application tables"] : []),
		];
		const why = powers.length === 0 ? "" : ` (${powers.join(", ")}: SET ROLE to it escapes row-level security)`;
		return { subject: `role ${membership.role}`, problem: `is a member of ${membership.reached}${why}; roles.ts declares no membership` };
	});
}

/** Thrown at boot when tenant isolation cannot be proven: the API must not serve a request. */
export class RuntimeRoleProofError extends Error {
	public constructor(failures: readonly RuntimeRoleProofFailure[]) {
		super(`Tenant isolation is not enforced by the database: ${failures.map((failure): string => `${failure.subject} ${failure.problem}`).join("; ")}`);
		this.name = "RuntimeRoleProofError";
	}
}

const RoleRowSchema = z.object({ rolsuper: z.boolean(), rolbypassrls: z.boolean() });
const TableRowSchema = z.object({ relname: z.string(), relrowsecurity: z.boolean(), relforcerowsecurity: z.boolean() });
const ReachRowSchema = z.object({ origin: DatabaseRoleNameSchema, reached: z.string(), rolsuper: z.boolean(), rolbypassrls: z.boolean(), owns_tables: z.boolean() });
const OwnerRowSchema = z.object({ relname: z.string(), owner: DatabaseRoleNameSchema });
const PrivilegeRowSchema = z.object({ relname: z.string(), grantee: DatabaseRoleNameSchema, privilege_type: z.string() });
const BoundaryRowSchema = z.object({ relname: z.string(), restrictive: z.array(z.string()) });

/** Where the proof's facts come from. */
export interface RuntimeRoleFactsReader {
	read(role: DatabaseRole, tables: readonly string[]): Promise<RuntimeRoleProofFacts>;
}

/** Reads the proof's facts from `pg_roles` and `pg_class` (catalogs have no RLS of their own). */
@Injectable()
export class RuntimeRoleCatalog implements RuntimeRoleFactsReader {
	public constructor(@Inject(PrismaService) private readonly prisma: Pick<PrismaService, "$queryRaw">) {}

	public async read(role: DatabaseRole, tables: readonly string[]): Promise<RuntimeRoleProofFacts> {
		const roleRows = z.array(RoleRowSchema).parse(await this.prisma.$queryRaw`SELECT rolsuper, rolbypassrls FROM pg_catalog.pg_roles WHERE rolname = ${role}`);
		const tableRows = z
			.array(TableRowSchema)
			.parse(
				await this.prisma
					.$queryRaw`SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = current_schema() AND c.relkind IN ('r', 'p') AND c.relname = ANY(${[...tables]})`,
			);
		const [roleRow] = roleRows;
		const byName = new Map(tableRows.map((row): [string, z.output<typeof TableRowSchema>] => [row.relname, row]));
		return {
			role: { role, exists: roleRow !== undefined, isSuperuser: roleRow?.rolsuper ?? false, bypassesRls: roleRow?.rolbypassrls ?? false },
			tables: tables.map((table: string): TableRlsFacts => {
				const row = byName.get(table);
				return { table, exists: row !== undefined, rlsEnabled: row?.relrowsecurity ?? false, rlsForced: row?.relforcerowsecurity ?? false };
			}),
			...(await this.readHardeningFacts(tables)),
		};
	}

	/** B.1–B.4 (tenant isolation plan, part B): what could undo row-level security without touching a policy. */
	private async readHardeningFacts(tables: readonly string[]): Promise<Omit<RuntimeRoleProofFacts, "role" | "tables">> {
		const roles = [...DATABASE_ROLE_NAMES];
		const reachRows = z.array(ReachRowSchema).parse(
			await this.prisma.$queryRaw`
				WITH RECURSIVE reach(origin, member_of) AS (
					SELECT r.rolname::text, m.roleid FROM pg_catalog.pg_roles r JOIN pg_catalog.pg_auth_members m ON m.member = r.oid WHERE r.rolname = ANY(${roles})
					UNION
					SELECT reach.origin, m.roleid FROM reach JOIN pg_catalog.pg_auth_members m ON m.member = reach.member_of
				)
				SELECT reach.origin, target.rolname::text AS reached, target.rolsuper, target.rolbypassrls,
					EXISTS (SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
						WHERE n.nspname = current_schema() AND c.relkind IN ('r', 'p') AND c.relowner = target.oid) AS owns_tables
				FROM reach JOIN pg_catalog.pg_roles target ON target.oid = reach.member_of
				ORDER BY reach.origin, target.rolname`,
		);
		const ownerRows = z.array(OwnerRowSchema).parse(
			await this.prisma.$queryRaw`
				SELECT c.relname::text, o.rolname::text AS owner FROM pg_catalog.pg_class c
				JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace JOIN pg_catalog.pg_roles o ON o.oid = c.relowner
				WHERE n.nspname = current_schema() AND c.relkind IN ('r', 'p') AND c.relname = ANY(${[...tables]}) AND o.rolname = ANY(${roles})
				ORDER BY c.relname`,
		);
		const privilegeRows = z.array(PrivilegeRowSchema).parse(
			await this.prisma.$queryRaw`
				SELECT c.relname::text, g.rolname::text AS grantee, a.privilege_type::text FROM pg_catalog.pg_class c
				JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace CROSS JOIN LATERAL aclexplode(c.relacl) a
				JOIN pg_catalog.pg_roles g ON g.oid = a.grantee
				WHERE n.nspname = current_schema() AND c.relkind IN ('r', 'p') AND g.rolname = ANY(${roles}) AND a.privilege_type = ANY(${[...UNFILTERED_PRIVILEGES]})
				ORDER BY c.relname, g.rolname, a.privilege_type`,
		);
		const boundaryRows = z.array(BoundaryRowSchema).parse(
			await this.prisma.$queryRaw`
				SELECT c.relname::text, coalesce(array_agg(p.polname::text ORDER BY p.polname) FILTER (WHERE p.polname IS NOT NULL), ARRAY[]::text[]) AS restrictive
				FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
				LEFT JOIN pg_catalog.pg_policy p ON p.polrelid = c.oid AND NOT p.polpermissive
				WHERE n.nspname = current_schema() AND c.relkind IN ('r', 'p') AND c.relname = ANY(${[...tables]})
					AND NOT (c.relname = ANY(${[...TENANT_BOUNDARY_EXEMPT_TABLES]}))
					AND (c.relname = ${TENANT_TABLE} OR EXISTS (SELECT 1 FROM pg_catalog.pg_attribute att WHERE att.attrelid = c.oid AND att.attname = 'tenantId' AND NOT att.attisdropped))
				GROUP BY c.relname
				ORDER BY c.relname`,
		);
		return {
			memberships: reachRows.map((row): RoleReachFacts => ({
				role: row.origin,
				reached: row.reached,
				isSuperuser: row.rolsuper,
				bypassesRls: row.rolbypassrls,
				ownsTables: row.owns_tables,
			})),
			ownedTables: ownerRows.map((row): TableOwnerFacts => ({ table: row.relname, owner: row.owner })),
			unfilteredPrivileges: privilegeRows.map((row): UnfilteredPrivilegeFacts => ({ table: row.relname, role: row.grantee, privilege: row.privilege_type })),
			tenantBoundaries: boundaryRows.map((row): TenantBoundaryFacts => ({ table: row.relname, present: row.restrictive.includes(tenantBoundaryPolicyName(row.relname)) })),
		};
	}
}

/** Boot gate and critical readiness indicator for {@link evaluateRuntimeRoleProof}. */
@Injectable()
export class RuntimeRoleProof implements OnModuleInit, ModuleHealthIndicator {
	private readonly logger: Logger = new Logger(RuntimeRoleProof.name);

	public constructor(@Inject(RuntimeRoleCatalog) private readonly catalog: RuntimeRoleFactsReader) {}

	public async onModuleInit(): Promise<void> {
		const failures = await this.failures();
		if (failures.length > 0) {
			throw new RuntimeRoleProofError(failures);
		}
		this.logger.log(`Tenant isolation proven: ${DEFAULT_DATABASE_ROLE} cannot bypass RLS and all ${String(APPLICATION_TABLES.length)} tables force it`);
	}

	public readonly isHealthy = async (): Promise<boolean> => (await this.failures()).length === 0;

	public readonly getReport = async (): Promise<ModuleHealthReport> => {
		const failures = await this.failures();
		return { role: DEFAULT_DATABASE_ROLE, tables: APPLICATION_TABLES.length, failures: failures.length };
	};

	private async failures(): Promise<readonly RuntimeRoleProofFailure[]> {
		return evaluateRuntimeRoleProof(await this.catalog.read(DEFAULT_DATABASE_ROLE, APPLICATION_TABLES));
	}
}
