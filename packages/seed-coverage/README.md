# `@kit/seed-coverage`

"Every table, every column" for any Prisma + Postgres product. After seeding, the audit fails when a table holds no rows, a nullable column is NULL in every row, an enum value appears in no row of its column, or a table named in the product's minimums is short. It also fails when `schema.prisma`, the generated client and the live database disagree, and when an exemption has gone stale. Exemptions are allowed only with a written reason a reviewer can judge — "not seeded yet" is never one.

| | |
|---|---|
| **Runtime** | Node |
| **Licence** | MIT. `"private": true` until the first publish (decision P4) |
| **Forbidden consumers** | Browser and mobile bundles (listed in `SERVER_ONLY_KIT_PACKAGES`) |

## Public exports

| Entry | What it gives | Needs |
|---|---|---|
| `@kit/seed-coverage` | `SeedCoverageAuditor`, `isCovered`, `formatSeedCoverageReport`, `schemaTablesFromDmmf`, `listSchemaFileModelNames`, `reconcileSchemaWithCatalog`, `parseExemptions`, `SeedCoverageExemptionSchema`, the `SeedCoverageCatalog` port | `zod` |
| `@kit/seed-coverage/pg` | `PgSeedCoverageCatalog`, `BEGIN_READ_ONLY_AUDIT_SQL`, `parseSeedCoverageConnection` and the SQL builders | `pg` |

## Binding it

```ts
const { connectionString, schemaName } = parseSeedCoverageConnection(process.env.DATABASE_URL);
const client = await new Pool({ connectionString, max: 1 }).connect();
for (const statement of BEGIN_READ_ONLY_AUDIT_SQL) await client.query(statement); // read-only, row_security = off
const report = await new SeedCoverageAuditor({
	catalog: new PgSeedCoverageCatalog(client, schemaName),
	schema: { tables: schemaTablesFromDmmf(Prisma.dmmf.datamodel.models), schemaFileModelNames: listSchemaFileModelNames(schemaText) },
	exemptions: MY_EXEMPTIONS,            // [{ kind: "null-column", table, column, reason }, …]
	minimumRows: { Product: 200 },        // optional
	softDeleteColumns: ["deletedAt", "deletedBy"],
}).audit();
await client.query("ROLLBACK");
console.log(formatSeedCoverageReport(report));
process.exitCode = isCovered(report) ? 0 : 1;
```

| Exemption kind | Covers |
|---|---|
| `empty-table` | a table no correct seeded database fills |
| `null-column` | one nullable column no correct row sets |
| `never-soft-deleted` | the soft-delete columns of a table nothing ever soft-deletes |
| `enum-value` | one enum value no correct row holds (e.g. a state a job clears in the same transaction) |

## Options

All passed in by the caller: the catalog (or any implementation of the port), the schema, exemptions, minimums and the soft-delete column names. The package never reads `process.env`.

## Required models

None. It reads whatever the product's schema declares.

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11). The auditor runs over an in-memory catalog; the Postgres reader over a recording query runner that pins every statement. The run against a real seeded database stays in the product (`db:check-seed-coverage` in CI).
