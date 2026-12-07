import { escapeIdentifier, type QueryResultRow } from "pg";
import { z } from "zod";

import type { CatalogColumn, EnumColumn, SeedCoverageCatalog, TableMeasurement } from "../seed-coverage";

// ============================================
// pg/pg-seed-coverage-catalog.ts — the live-database side of the seed-coverage audit
// ============================================
// Reads the Postgres catalog and counts rows through ONE client that the caller has put in a read-only transaction
// with `row_security = off` (`BEGIN_READ_ONLY_AUDIT_SQL`).
//
// Design: Adapter (`pg` behind the `SeedCoverageCatalog` port — DIP), pure SQL builders exported so tests pin the
// exact statements, every row parsed with a schema (the database is a boundary too).

/** Prisma's datasource URL names the Postgres schema in `?schema=`; Postgres defaults to `public`. */
export const DEFAULT_POSTGRES_SCHEMA = "public";

/** A plain `pg` connection string and the schema it targets. */
export interface SeedCoverageConnection {
	readonly connectionString: string;
	readonly schemaName: string;
}

/**
 * Splits a Prisma datasource URL into a plain `pg` connection string and the schema it targets.
 *
 * **How to use:** `const { connectionString, schemaName } = parseSeedCoverageConnection(process.env.DATABASE_URL)`.
 * **Where to use:** the product's seed-coverage command, before opening its client.
 * **Design:** pure parser (`pg` does not understand Prisma's `?schema=`).
 */
export function parseSeedCoverageConnection(databaseUrl: string): SeedCoverageConnection {
	const url = new URL(databaseUrl);
	const schemaName = url.searchParams.get("schema") ?? DEFAULT_POSTGRES_SCHEMA;
	url.search = "";
	return { connectionString: url.toString(), schemaName };
}

/**
 * Statements that open the audit transaction. `row_security = off` makes
 * Postgres raise an error instead of silently filtering rows whenever a policy
 * would apply — so the check either sees every row (superuser / BYPASSRLS /
 * non-forced table owner) or fails loudly; it can never pass on a partial view.
 */
export const BEGIN_READ_ONLY_AUDIT_SQL: readonly string[] = ["BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY", "SET LOCAL row_security = off"];

/** Ordinary tables and partitioned parents; partitions are counted through their parent. */
export const LIST_COLUMNS_SQL = `
SELECT c.relname AS "tableName", a.attname AS column_name, NOT a.attnotnull AS is_nullable
FROM pg_catalog.pg_attribute a
JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = $1
  AND c.relkind IN ('r', 'p')
  AND NOT c.relispartition
  AND a.attnum > 0
  AND NOT a.attisdropped
ORDER BY c.relname, a.attnum`;

const CatalogColumnRowSchema = z.object({ tableName: z.string(), column_name: z.string(), is_nullable: z.boolean() });

/** `count(...)` is bigint, which `pg` returns as a decimal string. */
const CountSchema = z.coerce.number().int().nonnegative();

const ROW_COUNT_ALIAS = "row_count";

/**
 * Column alias of the i-th nullable column's populated-row count.
 *
 * **Design:** positional aliases (a column name never reaches an alias).
 */
function populatedAlias(index: number): string {
	return `populated_${String(index)}`;
}

/**
 * A count the measurement query must have returned; a missing alias is a bug in the query builder.
 *
 * **Design:** fail loudly rather than read a missing count as zero.
 */
function readCount(row: Readonly<Record<string, number>>, alias: string, tableName: string): number {
	const value = row[alias];
	if (value === undefined) {
		throw new Error(`Seed coverage: the measurement of ${tableName} returned no "${alias}" column`);
	}
	return value;
}

/**
 * One full scan per table: total rows plus non-NULL rows per nullable column. Identifiers are escaped.
 *
 * **How to use:** `buildMeasureTableSql("public", "User", ["deletedAt"])`.
 * **Where to use:** `PgSeedCoverageCatalog.measureTable` only.
 * **Design:** pure SQL builder (SRP), exported so the test pins the exact statement.
 */
export function buildMeasureTableSql(schemaName: string, tableName: string, nullableColumnNames: readonly string[]): string {
	const counts = nullableColumnNames.map((columnName: string, index: number): string => `count(${escapeIdentifier(columnName)}) AS ${populatedAlias(index)}`);
	return `SELECT ${[`count(*) AS ${ROW_COUNT_ALIAS}`, ...counts].join(", ")} FROM ${escapeIdentifier(schemaName)}.${escapeIdentifier(tableName)}`;
}

/**
 * Every enum-typed column (scalar or array of an enum) of the schema's ordinary tables, with the enum's labels in
 * declaration order (`pg_enum.enumsortorder`). Labels are cast to `text` so `pg` returns a JS string array.
 */
export const LIST_ENUM_COLUMNS_SQL = `
SELECT c.relname AS "tableName", a.attname AS column_name, (t.typcategory = 'A') AS is_list,
       array_agg(e.enumlabel::text ORDER BY e.enumsortorder) AS enum_values
FROM pg_catalog.pg_attribute a
JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
JOIN pg_catalog.pg_enum e ON e.enumtypid = CASE WHEN t.typcategory = 'A' THEN t.typelem ELSE t.oid END
WHERE n.nspname = $1
  AND c.relkind IN ('r', 'p')
  AND NOT c.relispartition
  AND a.attnum > 0
  AND NOT a.attisdropped
GROUP BY c.relname, a.attname, a.attnum, t.typcategory
ORDER BY c.relname, a.attnum`;

const EnumColumnRowSchema = z.object({ tableName: z.string(), column_name: z.string(), is_list: z.boolean(), enum_values: z.array(z.string()).min(1) });

/** Alias of the one column the enum-values query returns. */
const ENUM_VALUE_ALIAS = "value";

const EnumValueRowSchema = z.object({ [ENUM_VALUE_ALIAS]: z.string() });

/**
 * The distinct non-NULL values of one enum column, as text; a list column (`Role[]`) is unnested first, so each
 * element counts. Identifiers are escaped.
 *
 * **How to use:** `buildEnumValuesSql("public", { tableName: "Reward", columnName: "status", isList: false, … })`.
 * **Where to use:** `PgSeedCoverageCatalog.listEnumValuesInUse` only.
 * **Design:** pure SQL builder (SRP), exported so the spec pins the exact statement.
 */
export function buildEnumValuesSql(schemaName: string, column: EnumColumn): string {
	const columnSql = escapeIdentifier(column.columnName);
	const valueSql = column.isList ? `unnest(${columnSql})` : columnSql;
	const source = `${escapeIdentifier(schemaName)}.${escapeIdentifier(column.tableName)}`;
	return `SELECT DISTINCT ${ENUM_VALUE_ALIAS} FROM (SELECT ${valueSql}::text AS ${ENUM_VALUE_ALIAS} FROM ${source}) AS enum_values WHERE ${ENUM_VALUE_ALIAS} IS NOT NULL`;
}

/** The one `pg` capability the catalog needs (a `PoolClient` satisfies it; tests pass an in-memory fake). */
export interface SqlQueryRunner {
	query(text: string, values?: string[]): Promise<{ readonly rows: readonly QueryResultRow[] }>;
}

/**
 * The seeded database as the auditor's catalog port sees it.
 *
 * **How to use:** open one client, run `BEGIN_READ_ONLY_AUDIT_SQL`, then `new PgSeedCoverageCatalog(client, schemaName)`
 * as the auditor's `catalog`; roll back afterwards.
 * **Where to use:** the product's seed-coverage command.
 * **Design:** Adapter (see the file header).
 */
export class PgSeedCoverageCatalog implements SeedCoverageCatalog {
	private readonly _client: SqlQueryRunner;
	private readonly _schemaName: string;

	/**
	 * **How to use:** see the class example.
	 * **Where to use:** the product's seed-coverage command.
	 * **Design:** constructor injection of the (already read-only) client.
	 */
	public constructor(client: SqlQueryRunner, schemaName: string) {
		this._client = client;
		this._schemaName = schemaName;
	}

	/**
	 * Every column of the schema's tables, with its nullability.
	 *
	 * **How to use:** called by the auditor.
	 * **Where to use:** the catalog port.
	 * **Design:** port method.
	 */
	public async listColumns(): Promise<CatalogColumn[]> {
		const result = await this._client.query(LIST_COLUMNS_SQL, [this._schemaName]);
		return z
			.array(CatalogColumnRowSchema)
			.parse(result.rows)
			.map((row): CatalogColumn => ({ tableName: row.tableName, columnName: row.column_name, isNullable: row.is_nullable }));
	}

	/**
	 * Total rows of one table, and non-NULL rows per nullable column, in one scan.
	 *
	 * **How to use:** called by the auditor.
	 * **Where to use:** the catalog port.
	 * **Design:** port method.
	 */
	public async measureTable(tableName: string, nullableColumnNames: readonly string[]): Promise<TableMeasurement> {
		const result = await this._client.query(buildMeasureTableSql(this._schemaName, tableName, nullableColumnNames));
		const row = z.record(z.string(), CountSchema).parse(result.rows.at(0));
		const populatedRowCounts = new Map<string, number>();
		for (const [index, columnName] of nullableColumnNames.entries()) {
			populatedRowCounts.set(columnName, readCount(row, populatedAlias(index), tableName));
		}
		return { rowCount: readCount(row, ROW_COUNT_ALIAS, tableName), populatedRowCounts };
	}

	/**
	 * Every enum-typed column, with its enum's labels in declaration order.
	 *
	 * **How to use:** called by the auditor.
	 * **Where to use:** the catalog port.
	 * **Design:** port method.
	 */
	public async listEnumColumns(): Promise<EnumColumn[]> {
		const result = await this._client.query(LIST_ENUM_COLUMNS_SQL, [this._schemaName]);
		return z
			.array(EnumColumnRowSchema)
			.parse(result.rows)
			.map((row): EnumColumn => ({ tableName: row.tableName, columnName: row.column_name, values: row.enum_values, isList: row.is_list }));
	}

	/**
	 * The distinct values one enum column holds.
	 *
	 * **How to use:** called by the auditor.
	 * **Where to use:** the catalog port.
	 * **Design:** port method.
	 */
	public async listEnumValuesInUse(column: EnumColumn): Promise<readonly string[]> {
		const result = await this._client.query(buildEnumValuesSql(this._schemaName, column));
		return z
			.array(EnumValueRowSchema)
			.parse(result.rows)
			.map((row): string => row.value);
	}
}
