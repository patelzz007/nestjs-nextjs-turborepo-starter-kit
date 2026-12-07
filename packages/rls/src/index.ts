// Row-level security as code for Postgres: a product declares its roles, helper functions, triggers and table
// policies in TypeScript; this package renders them into deterministic SQL files, validates the apply order,
// applies them transactionally (with the withheld-privilege REVOKEs and the row-audit triggers), writes the
// manifest an independent security doctor checks, and checks hand-written SQL against the schema. Node only.
export {
	assertPlanMatchesDisk,
	assertRlsHelperDependencies,
	assertRlsRoleDependencies,
	buildRlsApplyPlan,
	stripSqlComments,
	type RlsApplyLayout,
	type RlsPlanFile,
} from "./apply/apply-plan";
export {
	ACTOR_SETTING,
	buildRowAuditSql,
	CURRENT_ACTOR_FUNCTION,
	planRowAudit,
	PRISMA_MIGRATIONS_TABLE,
	ROW_AUDIT_COLUMNS,
	ROW_AUDIT_FUNCTION,
	ROW_AUDIT_TRIGGER,
	RowAuditPlanError,
	SEED_ACTOR,
	type RowAuditCatalogTable,
	type RowAuditPlan,
} from "./apply/row-audit";
export {
	ALLOW_POLICY_DROPS_FLAG,
	policyDropsAllowed,
	runSqlInTransaction,
	runSqlScripts,
	SQL_SCRIPT_MAX_ATTEMPTS,
	stripPrismaQueryParams,
	UNDECLARED_POLICY_NOTICE,
	type SqlNotice,
	type SqlRunLog,
	type SqlScript,
	type SqlSessionClient,
	type SqlSessionPool,
	type SqlTransactionOptions,
} from "./apply/sql-runner";
export {
	buildWithheldPrivilegeRevocationSql,
	findHandWrittenRevokes,
	findUnknownWithheldPrivilegeTables,
	listWithheldPrivileges,
	WithheldPrivilegeDeclarationError,
	type WithheldPrivilege,
	type WithheldPrivilegeEntry,
	type WithheldPrivilegeRevocation,
} from "./apply/withheld-privileges";
export { findStaleGeneratedFiles, type CommittedFileReader } from "./check/generated-files";
export { MissingRegexGroupError, namedGroup } from "./check/regex-groups";
export { collectRlsEnabledTableNames, parsePrismaSchemaModels, schemaSecurityTables, type PrismaTableModel, type SchemaSecurityTables } from "./check/schema-models";
export { findUnknownReferences, readSchemaColumns, type SchemaColumns, type UnknownReference } from "./check/sql-references";
export { combineDeclarations, DuplicateDeclarationError, type DeclarationSource } from "./generator/declarations";
export {
	assertDeleteMatchesWrite,
	fileHeader,
	heading,
	renderFunctions,
	renderGrants,
	renderPolicies,
	renderPolicyStatement,
	renderRoles,
	renderStalePolicyCleanup,
	renderTriggers,
	sqlName,
	type DatabaseRole,
	type ExtraPolicy,
	type GeneratedFile,
	type GeneratorLayout,
	type NamedPolicy,
	type PolicyFileInputs,
	type ResetScope,
	type RoleSet,
	type SecurityFunction,
	type SecurityTrigger,
	type SequencePrivilege,
	type TableGrant,
	type TablePrivilege,
} from "./generator/render";
export {
	buildSecurityManifest,
	renderSecurityManifest,
	SECURITY_MANIFEST_VERSION,
	type ManifestTenantTable,
	type SecurityManifest,
	type SecurityManifestInputs,
} from "./generator/security-manifest";
export { buildSystemOperationScopesSql, findUnknownScopeTables, SystemOperationScopeError, type ScopedOperations } from "./generator/system-operation-scopes";
export { checked, checkedTable, SAFE_IDENTIFIER } from "./policy/checked";
export { permitted } from "./policy/permission-check";
export { bothWays, PolicyDeclarationError, systemBypass, type PolicyClauses } from "./policy/policy-clauses";
export {
	derivedTenantBoundaryMode,
	planTenantBoundaries,
	renderTenantBoundary,
	TENANT_COLUMN,
	tenantBoundaryCondition,
	type BoundaryPolicy,
	type ColumnTenantBoundaryDeclaration,
	type ResolvedTenantBoundary,
	type TenantBoundary,
	type TenantBoundaryDeclarations,
	type TenantBoundaryExemption,
	type TenantBoundaryMode,
	type TenantBoundaryOptions,
	type TenantBoundaryPlan,
	type UnboundAdmission,
} from "./policy/tenant-boundary";
export { sql } from "./sql";
