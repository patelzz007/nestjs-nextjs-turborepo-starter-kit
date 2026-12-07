import { describe, expect, it } from "vitest";

import { MIN_EXEMPTION_REASON_LENGTH, type SeedCoverageExemption } from "../exemptions";
import {
	formatSeedCoverageReport,
	isCovered,
	listSchemaFileModelNames,
	parseExemptions,
	PRISMA_MIGRATIONS_TABLE,
	SeedCoverageAuditor,
	schemaTablesFromDmmf,
	type CatalogColumn,
	type EnumColumn,
	type SeedCoverageCatalog,
	type SeedCoverageReport,
	type SeedCoverageSchema,
	type TableMeasurement,
} from "../seed-coverage";

// The checks of one product's real schema, exemption list and minimums live in that product (the starter API:
// scripts/lib/__tests__/seed-coverage-wiring.spec.ts).

/** A base model's soft-delete pair, as a product passes it. */
const SOFT_DELETE_COLUMNS: readonly string[] = ["deletedAt", "deletedBy"];
const VALID_REASON = "Mutually exclusive with another column by design: exactly one of the two is ever set.";

/** One in-memory row: column → value (`null` = SQL NULL, a list = a Postgres array column). */
type FakeRow = Readonly<Record<string, string | readonly string[] | null>>;

/** One in-memory table: its catalog columns, its enum columns (as `pg_enum` would list them) and its rows. */
interface FakeTable {
	readonly columns: readonly CatalogColumn[];
	readonly enumColumns?: readonly EnumColumn[];
	readonly rows: readonly FakeRow[];
}

/** The values one cell contributes to `SELECT DISTINCT` (each element of a list; nothing for NULL). */
function cellValues(value: string | readonly string[] | null | undefined): readonly string[] {
	if (value === null || value === undefined) {
		return [];
	}
	return [value].flat();
}

/** An in-memory `SeedCoverageCatalog`: measures rows exactly as `count(*)` / `count(column)` would. */
class InMemorySeedCoverageCatalog implements SeedCoverageCatalog {
	public readonly measuredTables: string[] = [];

	private readonly _tables: ReadonlyMap<string, FakeTable>;

	public constructor(tables: ReadonlyMap<string, FakeTable>) {
		this._tables = tables;
	}

	public listColumns(): Promise<CatalogColumn[]> {
		return Promise.resolve([...this._tables.values()].flatMap((table: FakeTable): CatalogColumn[] => [...table.columns]));
	}

	public measureTable(tableName: string, nullableColumnNames: readonly string[]): Promise<TableMeasurement> {
		this.measuredTables.push(tableName);
		const rows = this._tables.get(tableName)?.rows ?? [];
		const populatedRowCounts = new Map<string, number>(
			nullableColumnNames.map((column: string): [string, number] => [column, rows.filter((row) => (row[column] ?? null) !== null).length]),
		);
		return Promise.resolve({ rowCount: rows.length, populatedRowCounts });
	}

	public listEnumColumns(): Promise<EnumColumn[]> {
		return Promise.resolve([...this._tables.values()].flatMap((table: FakeTable): EnumColumn[] => [...(table.enumColumns ?? [])]));
	}

	public listEnumValuesInUse(enumColumn: EnumColumn): Promise<readonly string[]> {
		const rows = this._tables.get(enumColumn.tableName)?.rows ?? [];
		return Promise.resolve([...new Set(rows.flatMap((row: FakeRow): readonly string[] => cellValues(row[enumColumn.columnName])))]);
	}
}

function column(tableName: string, columnName: string, isNullable: boolean): CatalogColumn {
	return { tableName, columnName, isNullable };
}

/** `User(id, deletedAt?)` and `Tag(id, note?)`, both declared in the schema. */
function buildFixture(options: { readonly userRows: readonly FakeRow[]; readonly tagRows: readonly FakeRow[]; readonly extraTables?: ReadonlyMap<string, FakeTable> }): {
	catalog: InMemorySeedCoverageCatalog;
	schema: SeedCoverageSchema;
} {
	const tables = new Map<string, FakeTable>([
		["User", { columns: [column("User", "id", false), column("User", "deletedAt", true)], rows: options.userRows }],
		["Tag", { columns: [column("Tag", "id", false), column("Tag", "note", true)], rows: options.tagRows }],
		...(options.extraTables ?? new Map<string, FakeTable>()),
	]);
	return {
		catalog: new InMemorySeedCoverageCatalog(tables),
		schema: {
			tables: [
				{ modelName: "User", tableName: "User", columnNames: ["id", "deletedAt"] },
				{ modelName: "Tag", tableName: "Tag", columnNames: ["id", "note"] },
			],
			schemaFileModelNames: ["User", "Tag"],
		},
	};
}

function audit(
	fixture: { catalog: SeedCoverageCatalog; schema: SeedCoverageSchema },
	exemptions: readonly SeedCoverageExemption[] = [],
	minimumRows: Readonly<Record<string, number>> = {},
): Promise<SeedCoverageReport> {
	return new SeedCoverageAuditor({ catalog: fixture.catalog, schema: fixture.schema, exemptions, minimumRows, softDeleteColumns: SOFT_DELETE_COLUMNS }).audit();
}

/** The status enum of the `Order` fixture table, and its list-typed `labels` column. */
const ORDER_STATUS: EnumColumn = { tableName: "Order", columnName: "status", values: ["OPEN", "PAID", "REFUNDED"], isList: false };
const ORDER_LABELS: EnumColumn = { tableName: "Order", columnName: "labels", values: ["GIFT", "RUSH"], isList: true };

/** The fully seeded fixture plus `Order(id, status, labels[])`, an enum-bearing table. */
function withOrderTable(rows: readonly FakeRow[]): { catalog: InMemorySeedCoverageCatalog; schema: SeedCoverageSchema } {
	const fixture = buildFixture({
		...FULLY_SEEDED,
		extraTables: new Map<string, FakeTable>([
			[
				"Order",
				{
					columns: [column("Order", "id", false), column("Order", "status", false), column("Order", "labels", false)],
					enumColumns: [ORDER_STATUS, ORDER_LABELS],
					rows,
				},
			],
		]),
	});
	return {
		catalog: fixture.catalog,
		schema: {
			tables: [...fixture.schema.tables, { modelName: "Order", tableName: "Order", columnNames: ["id", "status", "labels"] }],
			schemaFileModelNames: [...fixture.schema.schemaFileModelNames, "Order"],
		},
	};
}

const EVERY_ORDER_STATE: readonly FakeRow[] = [
	{ id: "o1", status: "OPEN", labels: ["GIFT"] },
	{ id: "o2", status: "PAID", labels: [] },
	{ id: "o3", status: "REFUNDED", labels: ["RUSH", "GIFT"] },
];

const FULLY_SEEDED = {
	userRows: [
		{ id: "u1", deletedAt: null },
		{ id: "u2", deletedAt: "1767225600000" },
	],
	tagRows: [{ id: "t1", note: "launch" }],
};

describe("SeedCoverageAuditor", () => {
	it("passes when every table has rows and every nullable column is populated in at least one row", async () => {
		const report = await audit(buildFixture(FULLY_SEEDED));

		expect(isCovered(report)).toBe(true);
		expect(report.tablesChecked).toBe(2);
		expect(report.nullableColumnsChecked).toBe(2);
		expect(formatSeedCoverageReport(report)).toContain("every enum value is seeded and every volume minimum is met.");
	});

	describe("every enum value seeded (P-07)", () => {
		it("passes when every value of every enum column appears, list columns counted element by element", async () => {
			const report = await audit(withOrderTable(EVERY_ORDER_STATE));

			expect(isCovered(report)).toBe(true);
			expect(report.enumColumnsChecked).toBe(2);
			expect(report.missingEnumValues).toEqual([]);
		});

		it("fails when a state is deliberately removed from the seed, naming the column and value", async () => {
			const withoutRefunds = EVERY_ORDER_STATE.filter((row: FakeRow): boolean => row.status !== "REFUNDED");
			const report = await audit(withOrderTable(withoutRefunds));

			expect(isCovered(report)).toBe(false);
			expect(report.missingEnumValues).toEqual([
				{ tableName: "Order", columnName: "status", value: "REFUNDED" },
				{ tableName: "Order", columnName: "labels", value: "RUSH" },
			]);
			expect(formatSeedCoverageReport(report)).toContain("Enum values no row holds (seed a row in that state) (2):\n  - Order.status = REFUNDED\n  - Order.labels = RUSH");
		});

		it("reports an empty table once, not once per enum value", async () => {
			const report = await audit(withOrderTable([]));

			expect(report.emptyTables).toEqual(["Order"]);
			expect(report.missingEnumValues).toEqual([]);
		});

		it("accepts an enum-value exemption, and flags it stale once the seed holds the value", async () => {
			const exemption: SeedCoverageExemption = { kind: "enum-value", table: "Order", column: "status", value: "REFUNDED", reason: VALID_REASON };
			const missing = await audit(withOrderTable(EVERY_ORDER_STATE.map((row: FakeRow): FakeRow => (row.status === "REFUNDED" ? { ...row, status: "OPEN" } : row))), [
				exemption,
			]);
			const seeded = await audit(withOrderTable(EVERY_ORDER_STATE), [exemption]);

			expect(isCovered(missing)).toBe(true);
			expect(missing.exemptedGaps).toEqual([exemption]);
			expect(isCovered(seeded)).toBe(false);
			expect(seeded.staleExemptions).toEqual([expect.stringContaining("enum-value Order.status=REFUNDED")]);
		});

		it("never lets an empty-table exemption cover a NULL-only column of that table", async () => {
			const exemption: SeedCoverageExemption = { kind: "empty-table", table: "User", reason: VALID_REASON };
			const report = await audit(buildFixture({ ...FULLY_SEEDED, userRows: [{ id: "u1", deletedAt: null }] }), [exemption]);

			expect(report.nullOnlyColumns).toEqual([{ tableName: "User", columnName: "deletedAt", rowCount: 1 }]);
			expect(report.staleExemptions).toEqual([expect.stringContaining("empty-table User")]);
		});

		it("never lets an enum-value exemption cover a NULL-only column", async () => {
			const exemption: SeedCoverageExemption = { kind: "enum-value", table: "User", column: "deletedAt", value: "X", reason: VALID_REASON };
			const report = await audit(buildFixture({ ...FULLY_SEEDED, userRows: [{ id: "u1", deletedAt: null }] }), [exemption]);

			expect(report.nullOnlyColumns).toEqual([{ tableName: "User", columnName: "deletedAt", rowCount: 1 }]);
			expect(report.staleExemptions).toEqual([expect.stringContaining("enum-value User.deletedAt=X")]);
		});
	});

	describe("volume minimums (P-07)", () => {
		it("passes when every table meets its minimum", async () => {
			expect(isCovered(await audit(buildFixture(FULLY_SEEDED), [], { User: 2, Tag: 1 }))).toBe(true);
		});

		it("fails when a table holds fewer rows than its minimum", async () => {
			const report = await audit(buildFixture(FULLY_SEEDED), [], { User: 3, Tag: 5 });

			expect(isCovered(report)).toBe(false);
			expect(report.belowMinimumTables).toEqual([
				{ tableName: "Tag", rowCount: 1, minimum: 5 },
				{ tableName: "User", rowCount: 2, minimum: 3 },
			]);
			expect(formatSeedCoverageReport(report)).toContain("User: 2 rows, at least 3 expected");
		});

		it("fails on a minimum naming no table, so a renamed model cannot silently drop its minimum", async () => {
			const report = await audit(buildFixture(FULLY_SEEDED), [], { Invoice: 1, Archive: 1 });

			expect(isCovered(report)).toBe(false);
			expect(report.unknownMinimumTables).toEqual(["Archive", "Invoice"]);
			expect(formatSeedCoverageReport(report)).toContain("Minimum-rows entries naming no table (rename or remove them) (2):");
		});
	});

	it("fails on a table with zero rows, without also listing its columns as gaps", async () => {
		const report = await audit(buildFixture({ ...FULLY_SEEDED, tagRows: [] }));

		expect(isCovered(report)).toBe(false);
		expect(report.emptyTables).toEqual(["Tag"]);
		expect(report.nullOnlyColumns).toEqual([]);
		expect(formatSeedCoverageReport(report)).toContain("Empty tables (seed at least one realistic row) (1):\n  - Tag");
	});

	it("fails on a nullable column that is NULL in every row (e.g. no soft-deleted row was seeded)", async () => {
		const report = await audit(buildFixture({ ...FULLY_SEEDED, userRows: [{ id: "u1", deletedAt: null }] }));

		expect(isCovered(report)).toBe(false);
		expect(report.nullOnlyColumns).toEqual([{ tableName: "User", columnName: "deletedAt", rowCount: 1 }]);
		expect(formatSeedCoverageReport(report)).toContain("User (1 rows): deletedAt");
	});

	it("never checks NOT NULL columns for population (the database already guarantees them)", async () => {
		const fixture = buildFixture(FULLY_SEEDED);
		const report = await audit(fixture);

		expect(report.nullableColumnsChecked).toBe(2);
		expect(fixture.catalog.measuredTables.sort()).toEqual(["Tag", "User"]);
	});

	it("ignores Prisma's _prisma_migrations bookkeeping table", async () => {
		const extraTables = new Map<string, FakeTable>([[PRISMA_MIGRATIONS_TABLE, { columns: [column(PRISMA_MIGRATIONS_TABLE, "finished_at", true)], rows: [] }]]);
		const report = await audit(buildFixture({ ...FULLY_SEEDED, extraTables }));

		expect(isCovered(report)).toBe(true);
	});

	describe("schema ↔ database reconciliation", () => {
		it("fails when the database has a table schema.prisma does not declare", async () => {
			const extraTables = new Map<string, FakeTable>([["legacy_things", { columns: [column("legacy_things", "id", false)], rows: [{ id: "x" }] }]]);
			const report = await audit(buildFixture({ ...FULLY_SEEDED, extraTables }));

			expect(report.drift.tablesMissingFromSchema).toEqual(["legacy_things"]);
			expect(isCovered(report)).toBe(false);
		});

		it("fails when a schema model has no table (a new model nobody migrated can never be missed)", async () => {
			const fixture = buildFixture(FULLY_SEEDED);
			const schema: SeedCoverageSchema = {
				tables: [...fixture.schema.tables, { modelName: "Invoice", tableName: "invoices", columnNames: ["id"] }],
				schemaFileModelNames: [...fixture.schema.schemaFileModelNames, "Invoice"],
			};
			const report = await audit({ catalog: fixture.catalog, schema });

			expect(report.drift.tablesMissingFromDatabase).toEqual(["invoices"]);
			expect(isCovered(report)).toBe(false);
		});

		it("fails on a column that exists on only one side", async () => {
			const fixture = buildFixture(FULLY_SEEDED);
			const schema: SeedCoverageSchema = {
				...fixture.schema,
				tables: [
					{ modelName: "User", tableName: "User", columnNames: ["id", "deletedAt", "nickname"] },
					{ modelName: "Tag", tableName: "Tag", columnNames: ["id"] },
				],
			};
			const report = await audit({ catalog: fixture.catalog, schema });

			expect(report.drift.columnsMissingFromDatabase).toEqual(["User.nickname"]);
			expect(report.drift.columnsMissingFromSchema).toEqual(["Tag.note"]);
			expect(isCovered(report)).toBe(false);
		});

		it("fails when the generated client is stale relative to schema.prisma", async () => {
			const fixture = buildFixture(FULLY_SEEDED);
			const report = await audit({ catalog: fixture.catalog, schema: { ...fixture.schema, schemaFileModelNames: ["User", "Tag", "Invoice"] } });

			expect(report.drift.modelsMissingFromGeneratedClient).toEqual(["Invoice"]);
			expect(formatSeedCoverageReport(report)).toContain("run `pnpm db:generate`");
			expect(isCovered(report)).toBe(false);
		});
	});

	describe("exemptions", () => {
		it("accepts a listed gap and reports it as exempted", async () => {
			const exemption: SeedCoverageExemption = { kind: "null-column", table: "User", column: "deletedAt", reason: VALID_REASON };
			const report = await audit(buildFixture({ ...FULLY_SEEDED, userRows: [{ id: "u1", deletedAt: null }] }), [exemption]);

			expect(isCovered(report)).toBe(true);
			expect(report.exemptedGaps).toEqual([exemption]);
		});

		it("accepts a listed empty table", async () => {
			const report = await audit(buildFixture({ ...FULLY_SEEDED, tagRows: [] }), [{ kind: "empty-table", table: "Tag", reason: VALID_REASON }]);

			expect(isCovered(report)).toBe(true);
		});

		it("fails on an exemption the seed no longer needs, so the list only ever shrinks", async () => {
			const report = await audit(buildFixture(FULLY_SEEDED), [{ kind: "null-column", table: "User", column: "deletedAt", reason: VALID_REASON }]);

			expect(isCovered(report)).toBe(false);
			expect(report.staleExemptions).toEqual([expect.stringContaining("null-column User.deletedAt")]);
		});

		it("fails on an exemption naming a table or column that does not exist", async () => {
			const report = await audit(buildFixture(FULLY_SEEDED), [{ kind: "empty-table", table: "no_such_table", reason: VALID_REASON }]);

			expect(report.staleExemptions).toEqual([expect.stringContaining("empty-table no_such_table")]);
		});

		it("rejects an exemption without a real written reason", () => {
			expect(() => parseExemptions([{ kind: "empty-table", table: "Tag", reason: "not seeded" }])).toThrow();
			expect(() => parseExemptions([{ kind: "empty-table", table: "Tag", reason: "x".repeat(MIN_EXEMPTION_REASON_LENGTH) }])).not.toThrow();
		});

		it("rejects a duplicated exemption", () => {
			const entry: SeedCoverageExemption = { kind: "empty-table", table: "Tag", reason: VALID_REASON };

			expect(() => parseExemptions([entry, entry])).toThrow("Duplicate seed-coverage exemption: empty-table Tag");
		});

		describe("never-soft-deleted", () => {
			/** `Entry(id, deletedAt?, deletedBy?, note?)`: a table whose rows are never soft-deleted. */
			function withEntryTable(rows: readonly FakeRow[]): { catalog: InMemorySeedCoverageCatalog; schema: SeedCoverageSchema } {
				const fixture = buildFixture({
					...FULLY_SEEDED,
					extraTables: new Map<string, FakeTable>([
						[
							"Entry",
							{
								columns: [column("Entry", "id", false), column("Entry", "deletedAt", true), column("Entry", "deletedBy", true), column("Entry", "note", true)],
								rows,
							},
						],
					]),
				});
				return {
					catalog: fixture.catalog,
					schema: {
						tables: [...fixture.schema.tables, { modelName: "Entry", tableName: "Entry", columnNames: ["id", "deletedAt", "deletedBy", "note"] }],
						schemaFileModelNames: [...fixture.schema.schemaFileModelNames, "Entry"],
					},
				};
			}
			const entry: SeedCoverageExemption = { kind: "never-soft-deleted", table: "Entry", reason: VALID_REASON };

			it("covers exactly the soft-delete pair of the table", async () => {
				const report = await audit(withEntryTable([{ id: "e1", deletedAt: null, deletedBy: null, note: null }]), [entry]);

				expect(report.nullOnlyColumns).toEqual([{ tableName: "Entry", columnName: "note", rowCount: 1 }]);
				expect(report.exemptedGaps).toEqual([entry]);
				expect(report.staleExemptions).toEqual([]);
			});

			it("goes stale once the seed soft-deletes a row of the table", async () => {
				const report = await audit(withEntryTable([{ id: "e1", deletedAt: "1767225600000", deletedBy: "system:seed", note: "kept" }]), [entry]);

				expect(isCovered(report)).toBe(false);
				expect(report.staleExemptions).toEqual([expect.stringContaining("never-soft-deleted Entry")]);
			});
		});
	});

	it("defaults to no minimum-row rules", async () => {
		const fixture = buildFixture(FULLY_SEEDED);
		const report = await new SeedCoverageAuditor({ catalog: fixture.catalog, schema: fixture.schema, exemptions: [], softDeleteColumns: SOFT_DELETE_COLUMNS }).audit();

		expect(report.belowMinimumTables).toEqual([]);
		expect(isCovered(report)).toBe(true);
	});
});

describe("schemaTablesFromDmmf", () => {
	it("maps database names (from @@map / @map when a model declares them) and leaves relation fields out", () => {
		expect(
			schemaTablesFromDmmf([
				{
					name: "ApiKey",
					dbName: "ApiKey",
					fields: [
						{ name: "id", kind: "scalar" },
						{ name: "lastUsedAt", kind: "scalar", dbName: "lastUsedAt" },
						{ name: "status", kind: "enum" },
						{ name: "user", kind: "object" },
					],
				},
				{ name: "Product", dbName: null, fields: [{ name: "id", kind: "scalar", dbName: null }] },
			]),
		).toEqual([
			{ modelName: "ApiKey", tableName: "ApiKey", columnNames: ["id", "lastUsedAt", "status"] },
			{ modelName: "Product", tableName: "Product", columnNames: ["id"] },
		]);
	});
});

describe("listSchemaFileModelNames", () => {
	it("reads model declarations and ignores enums, comments and indented text", () => {
		const schema = ["enum Plan {", "  FREE", "}", "// model Commented {", "model User {", "  id String @id", "}", "model ApiKey{", "}", "  model Indented {"].join("\n");

		expect(listSchemaFileModelNames(schema)).toEqual(["User", "ApiKey"]);
	});
});
