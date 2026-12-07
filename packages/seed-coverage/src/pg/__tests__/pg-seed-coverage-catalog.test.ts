import type { QueryResultRow } from "pg";
import { describe, expect, it } from "vitest";

import {
	BEGIN_READ_ONLY_AUDIT_SQL,
	buildEnumValuesSql,
	buildMeasureTableSql,
	DEFAULT_POSTGRES_SCHEMA,
	LIST_COLUMNS_SQL,
	LIST_ENUM_COLUMNS_SQL,
	parseSeedCoverageConnection,
	PgSeedCoverageCatalog,
	type SqlQueryRunner,
} from "../pg-seed-coverage-catalog";

/** Records every statement and answers with canned rows. */
class RecordingQueryRunner implements SqlQueryRunner {
	public readonly statements: { text: string; values: string[] | undefined }[] = [];

	private readonly _rows: readonly QueryResultRow[];

	public constructor(rows: readonly QueryResultRow[]) {
		this._rows = rows;
	}

	public query(text: string, values?: string[]): Promise<{ readonly rows: readonly QueryResultRow[] }> {
		this.statements.push({ text, values });
		return Promise.resolve({ rows: this._rows });
	}
}

describe("parseSeedCoverageConnection", () => {
	it("strips Prisma's query parameters and reads the target schema from ?schema=", () => {
		expect(parseSeedCoverageConnection("postgresql://postgres:secret@localhost:5432/app?schema=tenant_a")).toEqual({
			connectionString: "postgresql://postgres:secret@localhost:5432/app",
			schemaName: "tenant_a",
		});
	});

	it("defaults to the public schema", () => {
		expect(parseSeedCoverageConnection("postgresql://postgres@localhost/app").schemaName).toBe(DEFAULT_POSTGRES_SCHEMA);
	});
});

describe("BEGIN_READ_ONLY_AUDIT_SQL", () => {
	it("opens a read-only transaction that errors instead of returning an RLS-filtered view", () => {
		expect(BEGIN_READ_ONLY_AUDIT_SQL.at(0)).toMatch(/READ ONLY/);
		expect(BEGIN_READ_ONLY_AUDIT_SQL).toContain("SET LOCAL row_security = off");
	});
});

describe("buildMeasureTableSql", () => {
	it("counts all rows and the non-NULL rows of each nullable column in one scan", () => {
		expect(buildMeasureTableSql("public", "User", ["deletedAt", "lockedUntil"])).toBe(
			'SELECT count(*) AS row_count, count("deletedAt") AS populated_0, count("lockedUntil") AS populated_1 FROM "public"."User"',
		);
	});

	it("escapes identifiers so a table or column name can never inject SQL", () => {
		expect(buildMeasureTableSql("public", 'evil"; DROP TABLE User; --', ['x"y'])).toBe(
			'SELECT count(*) AS row_count, count("x""y") AS populated_0 FROM "public"."evil""; DROP TABLE User; --"',
		);
	});

	it("counts only rows when the table has no nullable column", () => {
		expect(buildMeasureTableSql("public", "Role", [])).toBe('SELECT count(*) AS row_count FROM "public"."Role"');
	});
});

describe("buildEnumValuesSql (P-07)", () => {
	it("selects the distinct non-NULL values of a scalar enum column as text", () => {
		expect(buildEnumValuesSql("public", { tableName: "Reward", columnName: "status", values: [], isList: false })).toBe(
			'SELECT DISTINCT value FROM (SELECT "status"::text AS value FROM "public"."Reward") AS enum_values WHERE value IS NOT NULL',
		);
	});

	it("unnests a list column so each element counts, and escapes identifiers", () => {
		expect(buildEnumValuesSql("public", { tableName: 'Odd"Table', columnName: "scopes", values: [], isList: true })).toBe(
			'SELECT DISTINCT value FROM (SELECT unnest("scopes")::text AS value FROM "public"."Odd""Table") AS enum_values WHERE value IS NOT NULL',
		);
	});
});

describe("PgSeedCoverageCatalog", () => {
	it("lists the schema's enum columns with their labels, from pg_enum", async () => {
		const runner = new RecordingQueryRunner([
			{ tableName: "Reward", column_name: "status", is_list: false, enum_values: ["DRAFT", "ACTIVE"] },
			{ tableName: "ApiKey", column_name: "scopes", is_list: true, enum_values: ["READ"] },
		]);

		await expect(new PgSeedCoverageCatalog(runner, "public").listEnumColumns()).resolves.toEqual([
			{ tableName: "Reward", columnName: "status", values: ["DRAFT", "ACTIVE"], isList: false },
			{ tableName: "ApiKey", columnName: "scopes", values: ["READ"], isList: true },
		]);
		expect(runner.statements).toEqual([{ text: LIST_ENUM_COLUMNS_SQL, values: ["public"] }]);
		await expect(
			new PgSeedCoverageCatalog(new RecordingQueryRunner([{ tableName: "Reward", column_name: "s", is_list: false, enum_values: [] }]), "public").listEnumColumns(),
		).rejects.toThrow();
	});

	it("returns the enum values in use, parsed from the rows", async () => {
		const runner = new RecordingQueryRunner([{ value: "ACTIVE" }, { value: "EXPIRED" }]);
		const column = { tableName: "Reward", columnName: "status", values: ["ACTIVE", "EXPIRED", "DRAFT"], isList: false };

		await expect(new PgSeedCoverageCatalog(runner, "public").listEnumValuesInUse(column)).resolves.toEqual(["ACTIVE", "EXPIRED"]);
		expect(runner.statements).toEqual([{ text: buildEnumValuesSql("public", column), values: undefined }]);
		await expect(new PgSeedCoverageCatalog(new RecordingQueryRunner([{ other: 1 }]), "public").listEnumValuesInUse(column)).rejects.toThrow();
	});

	it("lists ordinary-table columns of the configured schema with their nullability", async () => {
		const runner = new RecordingQueryRunner([
			{ tableName: "User", column_name: "id", is_nullable: false },
			{ tableName: "User", column_name: "deletedAt", is_nullable: true },
		]);

		await expect(new PgSeedCoverageCatalog(runner, "public").listColumns()).resolves.toEqual([
			{ tableName: "User", columnName: "id", isNullable: false },
			{ tableName: "User", columnName: "deletedAt", isNullable: true },
		]);
		expect(runner.statements).toEqual([{ text: LIST_COLUMNS_SQL, values: ["public"] }]);
	});

	it("parses pg's bigint count strings into a measurement", async () => {
		const runner = new RecordingQueryRunner([{ row_count: "41", populated_0: "3", populated_1: "0" }]);

		const measurement = await new PgSeedCoverageCatalog(runner, "public").measureTable("User", ["deletedAt", "lockedUntil"]);

		expect(measurement.rowCount).toBe(41);
		expect([...measurement.populatedRowCounts]).toEqual([
			["deletedAt", 3],
			["lockedUntil", 0],
		]);
	});

	it("fails loudly when the database returns an unexpected shape", async () => {
		await expect(new PgSeedCoverageCatalog(new RecordingQueryRunner([{ row_count: "1" }]), "public").measureTable("User", ["deletedAt"])).rejects.toThrow(
			'returned no "populated_0" column',
		);
		await expect(new PgSeedCoverageCatalog(new RecordingQueryRunner([{ tableName: "User" }]), "public").listColumns()).rejects.toThrow();
	});
});
