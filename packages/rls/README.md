# `@kit/rls`

Row-level security as code for PostgreSQL. A product declares, in TypeScript, its database roles, the helper functions its policies call, its hand-picked triggers and each table's policies; this package turns those declarations into deterministic SQL files, validates the order they are applied in, applies them transactionally, and writes the manifest an independent checker (the Go `security-doctor`) reads. It also checks hand-written SQL against the Prisma schema, so a renamed table or column fails a unit test instead of a production query.

The package holds the mechanism only. Which roles exist, what each may touch, the rule catalogue (what `owner` or `permission` means for this product) and every table's policies stay in the product.

| | |
|---|---|
| **Runtime** | Node (`node:fs`, `node:path`); the database is reached through a two-method port `pg` fits unchanged |
| **Licence** | MIT. `"private": true` until the first publish (decision P4) |
| **Forbidden consumers** | Browser bundles and mobile apps |

## Public exports

| Area | Exports | What they do |
|---|---|---|
| SQL building blocks | `sql`, `bothWays`, `systemBypass`, `permitted`, `checked`, `checkedTable`, `PolicyDeclarationError` | Write function bodies and policy clauses; refuse anything unsafe to interpolate |
| Rendering | `renderRoles`, `renderFunctions`, `renderTriggers`, `renderPolicies`, `renderPolicyStatement`, `renderGrants`, `renderStalePolicyCleanup`, `fileHeader`, `heading`, `sqlName` | The five generated files, byte-for-byte deterministic |
| Tenant boundary | `planTenantBoundaries`, `derivedTenantBoundaryMode`, `renderTenantBoundary`, `tenantBoundaryCondition` | The RESTRICTIVE per-tenant policy, derived from each table's rules or overridden with a written reason |
| System operations | `buildSystemOperationScopesSql`, `findUnknownScopeTables` | `app_rls_bypass_on(table)`, rendered from the product's operation registry |
| Manifest | `buildSecurityManifest`, `renderSecurityManifest`, `SECURITY_MANIFEST_VERSION` | What a correctly secured database looks like, for the doctor |
| Apply | `buildRlsApplyPlan`, `assertRlsHelperDependencies`, `assertRlsRoleDependencies`, `stripSqlComments`, `runSqlInTransaction`, `runSqlScripts`, `policyDropsAllowed` | Validate the order before any SQL runs; run each file in one transaction with a lock timeout and a retry on deadlock |
| Withheld privileges | `listWithheldPrivileges`, `buildWithheldPrivilegeRevocationSql`, `findHandWrittenRevokes` | Append-only and never-deleted tables, revoked after the blanket grant in the same transaction |
| Row audit | `planRowAudit`, `buildRowAuditSql` | `createdBy` / `updatedBy` / `updatedAt` / soft-delete columns stamped by a trigger on every table |
| Checks | `findStaleGeneratedFiles`, `findUnknownReferences`, `readSchemaColumns`, `parsePrismaSchemaModels`, `schemaSecurityTables`, `collectRlsEnabledTableNames` | Stale committed SQL, unknown tables and columns |
| Declarations | `combineDeclarations` | Join a package's declarations to the product's, refusing a key two sources declare |

## Options

Everything product-specific is a parameter: the layout written into each file's header (`GeneratorLayout`), the role order (`RoleSet`), the request role and boundary policy names (`TenantBoundaryOptions`), the generated folder and apply order (`RlsApplyLayout`), and the roles that run the row-audit actor function. The package never reads `process.env`.

## Required models

None. Every table it protects is the product's.

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11). The product's tests prove its generated SQL is byte-identical to the committed files, and its database end-to-end suites prove the policies hold.
