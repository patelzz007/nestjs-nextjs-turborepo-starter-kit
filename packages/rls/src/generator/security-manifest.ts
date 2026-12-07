import type { WithheldPrivilegeEntry } from "../apply/withheld-privileges";
import { TENANT_COLUMN, tenantBoundaryCondition, type ResolvedTenantBoundary, type TenantBoundaryMode } from "../policy/tenant-boundary";

/**
 * The security manifest: what a correctly secured database looks like, for an independent checker (a security
 * doctor) that reads it and never re-declares a role, a privilege or a policy. Written beside the generated SQL,
 * committed, and compared like the SQL files.
 */

/** Bumped when the manifest's shape changes, so an older checker refuses a newer manifest instead of misreading it. */
export const SECURITY_MANIFEST_VERSION = 1;

export interface ManifestTenantTable {
	readonly table: string;
	readonly column: string;
	readonly mode: TenantBoundaryMode;
	/** The RESTRICTIVE policy that must exist on the table. */
	readonly policy: string;
	/** The role the policy applies to. */
	readonly role: string;
	/** The condition as generated (PostgreSQL stores a normalised form; the checker reads its parts). */
	readonly condition: string;
	/** An index whose first column is the tenant column must exist, or every RLS check is a sequential scan. */
	readonly requiresLeadingIndex: boolean;
}

export interface SecurityManifest {
	readonly version: number;
	readonly generatedBy: string;
	/** Every role the product uses: none may be a member of another role, own a table or hold an unfiltered privilege. */
	readonly roles: readonly string[];
	readonly runtimeRole: string;
	readonly unfilteredPrivileges: readonly string[];
	/** Privileges the runtime role must NOT hold, per table. */
	readonly withheldPrivileges: readonly WithheldPrivilegeEntry[];
	readonly tenantTables: readonly ManifestTenantTable[];
	readonly tenantBoundaryExemptions: readonly string[];
	/** If this login exists, it must be NOINHERIT, default to the runtime role and belong to nothing else. */
	readonly pooledLogin: { readonly role: string; readonly memberOf: string; readonly defaultRole: string };
}

/** What the manifest is built from: the product's names and its resolved boundaries. */
export interface SecurityManifestInputs {
	/** One line naming the source and the command that regenerates it. */
	readonly generatedBy: string;
	readonly roles: readonly string[];
	readonly runtimeRole: string;
	readonly unfilteredPrivileges: readonly string[];
	readonly withheldPrivileges: readonly WithheldPrivilegeEntry[];
	readonly boundaries: readonly ResolvedTenantBoundary[];
	/** The boundary policy's name for a table. */
	readonly boundaryPolicyName: (table: string) => string;
	/** The role the boundaries apply to. */
	readonly boundaryRole: string;
	readonly tenantBoundaryExemptions: readonly string[];
	/** The login a transaction pooler connects as. */
	readonly pooledLoginRole: string;
}

/**
 * The manifest, deterministic: the same input always renders the same bytes.
 *
 * **How to use:** `const manifest = buildSecurityManifest({ generatedBy, roles, runtimeRole, … })`.
 * **Where to use:** the product's security generator, and tests that read the manifest as data.
 * **Design:** pure builder (sorted output; the checker never re-declares the rules).
 */
export function buildSecurityManifest(inputs: SecurityManifestInputs): SecurityManifest {
	const tenantTables = inputs.boundaries
		.map((boundary: ResolvedTenantBoundary): ManifestTenantTable => ({
			table: boundary.table,
			column: boundary.column,
			mode: boundary.mode,
			policy: inputs.boundaryPolicyName(boundary.table),
			role: inputs.boundaryRole,
			condition: tenantBoundaryCondition(boundary.table, boundary.column, boundary.mode),
			requiresLeadingIndex: boundary.column === TENANT_COLUMN,
		}))
		.toSorted((left: ManifestTenantTable, right: ManifestTenantTable): number => left.table.localeCompare(right.table));
	return {
		version: SECURITY_MANIFEST_VERSION,
		generatedBy: inputs.generatedBy,
		roles: [...inputs.roles],
		runtimeRole: inputs.runtimeRole,
		unfilteredPrivileges: [...inputs.unfilteredPrivileges],
		withheldPrivileges: inputs.withheldPrivileges,
		tenantTables,
		tenantBoundaryExemptions: [...inputs.tenantBoundaryExemptions].toSorted(),
		pooledLogin: { role: inputs.pooledLoginRole, memberOf: inputs.runtimeRole, defaultRole: inputs.runtimeRole },
	};
}

/**
 * The manifest as the committed file's text: two-space JSON and a final newline.
 *
 * **How to use:** `{ path: "prisma/rls/security-manifest.json", sql: renderSecurityManifest(inputs) }`.
 * **Where to use:** the product's security generator.
 * **Design:** thin serialiser over {@link buildSecurityManifest} (Single Responsibility).
 */
export function renderSecurityManifest(inputs: SecurityManifestInputs): string {
	return `${JSON.stringify(buildSecurityManifest(inputs), null, 2)}\n`;
}
