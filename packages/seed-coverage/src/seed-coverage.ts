import { z } from "zod";

import { SeedCoverageExemptionSchema, type SeedCoverageExemption } from "./exemptions";

/** Prisma's migration bookkeeping table: never seeded, never audited. */
export const PRISMA_MIGRATIONS_TABLE = "_prisma_migrations";

/**
 * The seed-coverage audit (a product's `db:check-seed-coverage`).
 *
 * After seeding, every table must hold at least one row and every
 * nullable column must hold a non-NULL value in at least one row, unless
 * the product's exemption list names the gap with a written reason.
 *
 * The table/column list comes from BOTH the Prisma schema (DMMF) and the live
 * Postgres catalog; any disagreement between the two is reported too, so a new
 * model, a new column or a stale generated client can never slip past the check.
 *
 * Two quality rules on top of "every table, every column":
 *   - every value of an enum column appears in at least one row of THAT column (lifecycle and status columns are
 *     enums, so every lifecycle state is seeded somewhere), unless an `enum-value` exemption gives the reason;
 *   - every table named in the product's minimum-rows table holds at least that many rows, so a volume regression
 *     fails CI.
 *
 * Design: SRP split — the auditor judges, the catalog port reads (`./pg` implements it), the formatter prints; DIP
 * (the database arrives through `SeedCoverageCatalog`); OCP (a new rule is a new report field and section).
 */

/**
 * One enum-typed column as the live database declares it: the enum's labels (`pg_enum`, in declaration order) and
 * whether the column holds a list (`Role[]`). Read from Postgres, not the DMMF: Prisma 7's runtime DMMF lists no
 * enums, and the database is what the seed actually wrote to.
 */
export interface EnumColumn {
	readonly tableName: string;
	readonly columnName: string;
	readonly values: readonly string[];
	readonly isList: boolean;
}

/** One table as `schema.prisma` declares it (model + its scalar/enum columns). */
export interface SchemaTable {
	readonly modelName: string;
	readonly tableName: string;
	readonly columnNames: readonly string[];
}

/** One column as the live database catalog reports it. */
export interface CatalogColumn {
	readonly tableName: string;
	readonly columnName: string;
	readonly isNullable: boolean;
}

/** Row count of one table plus, per nullable column, how many rows hold a non-NULL value. */
export interface TableMeasurement {
	readonly rowCount: number;
	readonly populatedRowCounts: ReadonlyMap<string, number>;
}

/**
 * Read-only access to the seeded database — the port the auditor depends on.
 *
 * **Design:** DIP — the auditor depends on this interface, never on `pg`; `PgSeedCoverageCatalog` is the adapter and
 * the spec passes an in-memory one. ISP — four read operations, nothing the auditor does not call.
 */
export interface SeedCoverageCatalog {
	listColumns(): Promise<CatalogColumn[]>;
	measureTable(tableName: string, nullableColumnNames: readonly string[]): Promise<TableMeasurement>;
	/** Every enum-typed column of the schema's tables, with its enum's labels. */
	listEnumColumns(): Promise<EnumColumn[]>;
	/** The distinct non-NULL values an enum column holds (each element, for a list column). */
	listEnumValuesInUse(column: EnumColumn): Promise<readonly string[]>;
}

/** The schema as Prisma sees it: the generated client's DMMF, plus the model names declared in `schema.prisma`. */
export interface SeedCoverageSchema {
	readonly tables: readonly SchemaTable[];
	readonly schemaFileModelNames: readonly string[];
}

/** Where `schema.prisma`, the generated client and the live database disagree. */
export interface SchemaCatalogDrift {
	readonly modelsMissingFromGeneratedClient: readonly string[];
	readonly modelsMissingFromSchemaFile: readonly string[];
	readonly tablesMissingFromDatabase: readonly string[];
	readonly tablesMissingFromSchema: readonly string[];
	readonly columnsMissingFromDatabase: readonly string[];
	readonly columnsMissingFromSchema: readonly string[];
}

export interface NullOnlyColumn {
	readonly tableName: string;
	readonly columnName: string;
	readonly rowCount: number;
}

/** An enum value no row of its column holds (P-07). */
export interface MissingEnumValue {
	readonly tableName: string;
	readonly columnName: string;
	readonly value: string;
}

/** A table with fewer rows than `SEED_MINIMUM_ROWS` promises (P-07). */
export interface BelowMinimumTable {
	readonly tableName: string;
	readonly rowCount: number;
	readonly minimum: number;
}

export interface SeedCoverageReport {
	readonly tablesChecked: number;
	readonly nullableColumnsChecked: number;
	readonly enumColumnsChecked: number;
	readonly drift: SchemaCatalogDrift;
	readonly emptyTables: readonly string[];
	readonly nullOnlyColumns: readonly NullOnlyColumn[];
	readonly missingEnumValues: readonly MissingEnumValue[];
	readonly belowMinimumTables: readonly BelowMinimumTable[];
	/** `SEED_MINIMUM_ROWS` keys that name no schema table (a renamed model): the minimum would silently never apply. */
	readonly unknownMinimumTables: readonly string[];
	readonly exemptedGaps: readonly SeedCoverageExemption[];
	readonly staleExemptions: readonly string[];
}

// ── DMMF → schema tables ────────────────────────────────────────────────────

/** The part of Prisma's runtime DMMF this check reads (structural, so tests need no generated client). */
export interface DmmfFieldShape {
	readonly name: string;
	readonly kind: string;
	readonly dbName?: string | null;
}

export interface DmmfModelShape {
	readonly name: string;
	readonly dbName: string | null;
	readonly fields: readonly DmmfFieldShape[];
}

/** DMMF field kind of a relation: it has no column of its own (its foreign key is a separate scalar field). */
const RELATION_FIELD_KIND = "object";

/**
 * Maps Prisma models to their tables (`@@map`) and columns (`@map`); relation fields have no column.
 *
 * **How to use:** `schemaTablesFromDmmf(Prisma.dmmf.datamodel.models)`.
 * **Where to use:** `scripts/db.ts check-seed-coverage`, and specs that compare the schema with the client.
 * **Design:** pure function (SRP: translate the DMMF; no I/O), structural input types so tests need no client.
 */
export function schemaTablesFromDmmf(models: readonly DmmfModelShape[]): SchemaTable[] {
	return models.map((model: DmmfModelShape): SchemaTable => ({
		modelName: model.name,
		tableName: model.dbName ?? model.name,
		columnNames: model.fields
			.filter((field: DmmfFieldShape): boolean => field.kind !== RELATION_FIELD_KIND)
			.map((field: DmmfFieldShape): string => field.dbName ?? field.name),
	}));
}

const SCHEMA_MODEL_DECLARATION = /^model\s+(?<model>\w+)\s*\{/gm;

/** The named group every {@link SCHEMA_MODEL_DECLARATION} match carries. */
const ModelDeclarationGroupsSchema = z.object({ model: z.string() });

/**
 * Model names declared in `schema.prisma` — compared with the DMMF to detect a stale generated client.
 *
 * **How to use:** `listSchemaFileModelNames(readFileSync("prisma/schema.prisma", "utf8"))`.
 * **Where to use:** building the auditor's `SeedCoverageSchema`.
 * **Design:** pure parser (named groups, validated).
 */
export function listSchemaFileModelNames(schemaContent: string): string[] {
	return [...schemaContent.matchAll(SCHEMA_MODEL_DECLARATION)].map((match: RegExpExecArray): string => ModelDeclarationGroupsSchema.parse(match.groups).model);
}

// ── Schema ↔ catalog reconciliation ─────────────────────────────────────────

/**
 * `Table.column`, as every report line names a column.
 *
 * **Design:** pure helper.
 */
function columnKey(tableName: string, columnName: string): string {
	return `${tableName}.${columnName}`;
}

/**
 * The values in locale order (reports read the same every run).
 *
 * **Design:** pure helper.
 */
function sorted(values: Iterable<string>): string[] {
	return [...values].sort((a: string, b: string): number => a.localeCompare(b));
}

/**
 * Groups catalog columns by table, leaving out Prisma's migration bookkeeping table.
 *
 * **How to use:** `groupCatalogColumns(await catalog.listColumns())`.
 * **Where to use:** the auditor, before reconciling and measuring.
 * **Design:** pure grouping.
 */
export function groupCatalogColumns(columns: readonly CatalogColumn[]): Map<string, CatalogColumn[]> {
	const byTable = new Map<string, CatalogColumn[]>();
	for (const column of columns) {
		if (column.tableName === PRISMA_MIGRATIONS_TABLE) {
			continue;
		}
		const tableColumns = byTable.get(column.tableName) ?? [];
		tableColumns.push(column);
		byTable.set(column.tableName, tableColumns);
	}
	return byTable;
}

/**
 * Where `schema.prisma`, the generated client and the live database disagree (models, tables, columns).
 *
 * **How to use:** `reconcileSchemaWithCatalog(schema, groupCatalogColumns(columns))`.
 * **Where to use:** the auditor; any check that must fail on a stale client or an unapplied migration.
 * **Design:** pure set comparison, sorted output.
 */
export function reconcileSchemaWithCatalog(schema: SeedCoverageSchema, catalogByTable: ReadonlyMap<string, readonly CatalogColumn[]>): SchemaCatalogDrift {
	const schemaTables = schema.tables;
	const dmmfModelNames = new Set(schemaTables.map((table: SchemaTable): string => table.modelName));
	const fileModelNames = new Set(schema.schemaFileModelNames);
	const schemaTableNames = new Set(schemaTables.map((table: SchemaTable): string => table.tableName));
	const columnsMissingFromDatabase: string[] = [];
	const columnsMissingFromSchema: string[] = [];

	for (const table of schemaTables) {
		const catalogColumns = catalogByTable.get(table.tableName);
		if (catalogColumns === undefined) {
			continue;
		}
		const catalogNames = new Set(catalogColumns.map((column: CatalogColumn): string => column.columnName));
		const schemaNames = new Set(table.columnNames);
		for (const name of schemaNames) {
			if (!catalogNames.has(name)) {
				columnsMissingFromDatabase.push(columnKey(table.tableName, name));
			}
		}
		for (const name of catalogNames) {
			if (!schemaNames.has(name)) {
				columnsMissingFromSchema.push(columnKey(table.tableName, name));
			}
		}
	}

	return {
		modelsMissingFromGeneratedClient: sorted([...fileModelNames].filter((name: string): boolean => !dmmfModelNames.has(name))),
		modelsMissingFromSchemaFile: sorted([...dmmfModelNames].filter((name: string): boolean => !fileModelNames.has(name))),
		tablesMissingFromDatabase: sorted([...schemaTableNames].filter((name: string): boolean => !catalogByTable.has(name))),
		tablesMissingFromSchema: sorted([...catalogByTable.keys()].filter((name: string): boolean => !schemaTableNames.has(name))),
		columnsMissingFromDatabase: sorted(columnsMissingFromDatabase),
		columnsMissingFromSchema: sorted(columnsMissingFromSchema),
	};
}

/**
 * Whether any of the six drift lists is non-empty.
 *
 * **How to use:** `hasDrift(report.drift)`.
 * **Where to use:** {@link isCovered}, and callers that only care about drift.
 * **Design:** pure predicate.
 */
export function hasDrift(drift: SchemaCatalogDrift): boolean {
	return (
		drift.modelsMissingFromGeneratedClient.length > 0 ||
		drift.modelsMissingFromSchemaFile.length > 0 ||
		drift.tablesMissingFromDatabase.length > 0 ||
		drift.tablesMissingFromSchema.length > 0 ||
		drift.columnsMissingFromDatabase.length > 0 ||
		drift.columnsMissingFromSchema.length > 0
	);
}

// ── Exemptions ──────────────────────────────────────────────────────────────

/**
 * Re-validates the allowlist at runtime (reason length, identifier shape) and rejects duplicate entries.
 *
 * **How to use:** `parseExemptions(MY_EXEMPTIONS)` — throws on the first invalid or duplicated entry.
 * **Where to use:** the auditor (always), and a product test that keeps its committed list valid.
 * **Design:** validate at the boundary even for code-defined data (fail fast).
 */
export function parseExemptions(entries: readonly SeedCoverageExemption[]): SeedCoverageExemption[] {
	const parsed = z.array(SeedCoverageExemptionSchema).parse(entries);
	const seen = new Set<string>();
	for (const entry of parsed) {
		const key = exemptionKey(entry);
		if (seen.has(key)) {
			throw new Error(`Duplicate seed-coverage exemption: ${key}`);
		}
		seen.add(key);
	}
	return parsed;
}

/**
 * The identity of an exemption (duplicates and stale entries are reported by it).
 *
 * **Design:** exhaustive switch over the kinds.
 */
function exemptionKey(entry: SeedCoverageExemption): string {
	switch (entry.kind) {
		case "empty-table":
			return `empty-table ${entry.table}`;
		case "null-column":
			return `null-column ${columnKey(entry.table, entry.column)}`;
		case "never-soft-deleted":
			return `never-soft-deleted ${entry.table}`;
		case "enum-value":
			return `enum-value ${columnKey(entry.table, entry.column)}=${entry.value}`;
	}
}

/**
 * Whether an exemption covers a NULL-only column: a `null-column` names it, a `never-soft-deleted` covers the soft-delete pair.
 *
 * **Design:** exhaustive switch over the kinds.
 */
function coversColumnGap(entry: SeedCoverageExemption, gap: NullOnlyColumn, softDeleteColumns: readonly string[]): boolean {
	switch (entry.kind) {
		case "empty-table":
		case "enum-value":
			return false;
		case "null-column":
			return entry.table === gap.tableName && entry.column === gap.columnName;
		case "never-soft-deleted":
			return entry.table === gap.tableName && softDeleteColumns.includes(gap.columnName);
	}
}

/**
 * Whether an exemption covers an enum value no row holds: only an `enum-value` entry naming that exact value.
 *
 * **Design:** pure predicate.
 */
function coversEnumGap(entry: SeedCoverageExemption, gap: MissingEnumValue): boolean {
	return entry.kind === "enum-value" && entry.table === gap.tableName && entry.column === gap.columnName && entry.value === gap.value;
}

// ── Auditor ─────────────────────────────────────────────────────────────────

interface MeasuredTable {
	readonly tableName: string;
	readonly nullableColumns: readonly string[];
	readonly enumColumns: readonly EnumColumn[];
	readonly measurement: TableMeasurement;
}

/** What {@link SeedCoverageAuditor} audits, and against which rules. */
export interface SeedCoverageAuditorOptions {
	readonly catalog: SeedCoverageCatalog;
	readonly schema: SeedCoverageSchema;
	readonly exemptions: readonly SeedCoverageExemption[];
	/** Tables that must hold at least this many rows (a volume regression fails). */
	readonly minimumRows?: Readonly<Record<string, number>>;
	/** The soft-delete columns a `never-soft-deleted` exemption covers (the product's base model, e.g. `deletedAt`, `deletedBy`). */
	readonly softDeleteColumns: readonly string[];
}

/**
 * Audits a seeded database against the schema. Depends only on the
 * `SeedCoverageCatalog` port, so it is unit-tested with an in-memory catalog.
 *
 * **How to use:** `await new SeedCoverageAuditor({ catalog, schema, exemptions, minimumRows, softDeleteColumns }).audit()`,
 * then `isCovered(report)` / `formatSeedCoverageReport(report)`.
 * **Where to use:** a product's `db:check-seed-coverage`, right after seeding (CI and local gates).
 * **Design:** SRP — it judges, the catalog reads and the formatter prints; DIP — the database comes in through the
 * port; OCP — a new rule is a new report field and section, the existing rules stay untouched.
 */
export class SeedCoverageAuditor {
	private readonly _catalog: SeedCoverageCatalog;
	private readonly _schema: SeedCoverageSchema;
	private readonly _exemptions: readonly SeedCoverageExemption[];
	private readonly _minimumRows: Readonly<Record<string, number>>;
	private readonly _softDeleteColumns: readonly string[];

	/**
	 * **How to use:** see the class example.
	 * **Where to use:** the product's seed-coverage command.
	 * **Design:** constructor injection of everything product-specific.
	 */
	public constructor(options: SeedCoverageAuditorOptions) {
		this._catalog = options.catalog;
		this._schema = options.schema;
		this._exemptions = options.exemptions;
		this._minimumRows = options.minimumRows ?? {};
		this._softDeleteColumns = options.softDeleteColumns;
	}

	/**
	 * Measures every table and returns every gap the exemptions do not cover, plus stale exemptions and drift.
	 *
	 * **How to use:** `const report = await auditor.audit()`.
	 * **Where to use:** the product's seed-coverage command.
	 * **Design:** read once, judge in memory.
	 */
	public async audit(): Promise<SeedCoverageReport> {
		const exemptions = parseExemptions(this._exemptions);
		const catalogByTable = groupCatalogColumns(await this._catalog.listColumns());
		const drift = reconcileSchemaWithCatalog(this._schema, catalogByTable);
		const measured = await this.measureSchemaTables(catalogByTable, await this._catalog.listEnumColumns());

		const emptyTables: string[] = [];
		const nullOnlyColumns: NullOnlyColumn[] = [];
		const missingEnumValues: MissingEnumValue[] = [];
		for (const table of measured) {
			if (table.measurement.rowCount === 0) {
				emptyTables.push(table.tableName);
				continue;
			}
			// The catalog measures exactly the nullable columns it was given, so its map holds every one of them.
			for (const [columnName, populatedRows] of table.measurement.populatedRowCounts) {
				if (populatedRows === 0) {
					nullOnlyColumns.push({ tableName: table.tableName, columnName, rowCount: table.measurement.rowCount });
				}
			}
			missingEnumValues.push(...(await this.missingEnumValuesOf(table)));
		}
		const { belowMinimumTables, unknownMinimumTables } = this.checkMinimumRows(measured);

		// An exemption is in use only while every gap it covers is still a gap: a `never-soft-deleted` table with one
		// soft-deleted row fills both columns, so the entry goes stale and must be removed.
		const isExempt = (entry: SeedCoverageExemption): boolean => {
			switch (entry.kind) {
				case "empty-table":
					return emptyTables.includes(entry.table);
				case "null-column":
					return nullOnlyColumns.some((gap: NullOnlyColumn): boolean => coversColumnGap(entry, gap, this._softDeleteColumns));
				case "never-soft-deleted":
					return this._softDeleteColumns.every((columnName: string): boolean =>
						nullOnlyColumns.some((gap: NullOnlyColumn): boolean => gap.tableName === entry.table && gap.columnName === columnName),
					);
				case "enum-value":
					return missingEnumValues.some((gap: MissingEnumValue): boolean => coversEnumGap(entry, gap));
			}
		};

		return {
			tablesChecked: measured.length,
			nullableColumnsChecked: measured.reduce((total: number, table: MeasuredTable): number => total + table.nullableColumns.length, 0),
			enumColumnsChecked: measured.reduce((total: number, table: MeasuredTable): number => total + table.enumColumns.length, 0),
			drift,
			emptyTables: emptyTables.filter((tableName: string): boolean => !exemptions.some((entry) => entry.kind === "empty-table" && entry.table === tableName)),
			nullOnlyColumns: nullOnlyColumns.filter(
				(gap: NullOnlyColumn): boolean => !exemptions.some((entry: SeedCoverageExemption): boolean => coversColumnGap(entry, gap, this._softDeleteColumns)),
			),
			missingEnumValues: missingEnumValues.filter((gap: MissingEnumValue): boolean => !exemptions.some((entry: SeedCoverageExemption): boolean => coversEnumGap(entry, gap))),
			belowMinimumTables,
			unknownMinimumTables,
			exemptedGaps: exemptions.filter(isExempt),
			staleExemptions: exemptions
				.filter((entry: SeedCoverageExemption): boolean => !isExempt(entry))
				.map((entry: SeedCoverageExemption): string => `${exemptionKey(entry)} — no such gap (the table/column is unknown or the seed now covers it); remove the entry`),
		};
	}

	/**
	 * Measures every schema table that exists in the database (missing ones are reported as drift), with its enum columns.
	 *
	 * **Design:** one catalog read per table, in name order.
	 */
	private async measureSchemaTables(catalogByTable: ReadonlyMap<string, readonly CatalogColumn[]>, enumColumns: readonly EnumColumn[]): Promise<MeasuredTable[]> {
		const measured: MeasuredTable[] = [];
		for (const table of [...this._schema.tables].sort((a: SchemaTable, b: SchemaTable): number => a.tableName.localeCompare(b.tableName))) {
			const catalogColumns = catalogByTable.get(table.tableName);
			if (catalogColumns === undefined) {
				continue;
			}
			const nullableColumns = catalogColumns.filter((column: CatalogColumn): boolean => column.isNullable).map((column: CatalogColumn): string => column.columnName);
			measured.push({
				tableName: table.tableName,
				nullableColumns,
				enumColumns: enumColumns.filter((column: EnumColumn): boolean => column.tableName === table.tableName),
				measurement: await this._catalog.measureTable(table.tableName, nullableColumns),
			});
		}
		return measured;
	}

	/**
	 * The enum values of a (non-empty) table that no row of their column holds, in declaration order.
	 *
	 * **Design:** set difference per enum column.
	 */
	private async missingEnumValuesOf(table: MeasuredTable): Promise<MissingEnumValue[]> {
		const missing: MissingEnumValue[] = [];
		for (const column of table.enumColumns) {
			const inUse = new Set(await this._catalog.listEnumValuesInUse(column));
			for (const value of column.values) {
				if (!inUse.has(value)) {
					missing.push({ tableName: table.tableName, columnName: column.columnName, value });
				}
			}
		}
		return missing;
	}

	/**
	 * Tables below their minimum, and minimum entries that name no measured table (a renamed model).
	 *
	 * **Design:** pure comparison against the measured counts.
	 */
	private checkMinimumRows(measured: readonly MeasuredTable[]): { belowMinimumTables: BelowMinimumTable[]; unknownMinimumTables: string[] } {
		const rowCounts = new Map(measured.map((table: MeasuredTable): [string, number] => [table.tableName, table.measurement.rowCount]));
		const belowMinimumTables: BelowMinimumTable[] = [];
		const unknownMinimumTables: string[] = [];
		for (const [tableName, minimum] of Object.entries(this._minimumRows)) {
			const rowCount = rowCounts.get(tableName);
			if (rowCount === undefined) {
				unknownMinimumTables.push(tableName);
			} else if (rowCount < minimum) {
				belowMinimumTables.push({ tableName, rowCount, minimum });
			}
		}
		return { belowMinimumTables: belowMinimumTables.sort((a, b): number => a.tableName.localeCompare(b.tableName)), unknownMinimumTables: sorted(unknownMinimumTables) };
	}
}

/**
 * Whether the seeded database passes every rule: no drift, no empty table, no NULL-only column, no unseeded enum
 * value, every volume minimum met, and no stale exemption or minimum.
 *
 * **How to use:** `isCovered(await auditor.audit())` decides the command's exit code.
 * **Where to use:** the product's seed-coverage command and the formatter's last line.
 * **Design:** pure predicate (SRP), kept beside the report type it reads.
 */
export function isCovered(report: SeedCoverageReport): boolean {
	return (
		!hasDrift(report.drift) &&
		report.emptyTables.length === 0 &&
		report.nullOnlyColumns.length === 0 &&
		report.missingEnumValues.length === 0 &&
		report.belowMinimumTables.length === 0 &&
		report.unknownMinimumTables.length === 0 &&
		report.staleExemptions.length === 0
	);
}

// ── Report formatting ───────────────────────────────────────────────────────

/**
 * A titled, counted bullet list — nothing at all when it is empty.
 *
 * **Design:** pure formatter.
 */
function section(title: string, lines: readonly string[]): string[] {
	return lines.length === 0 ? [] : [`${title} (${String(lines.length)}):`, ...lines.map((line: string): string => `  - ${line}`), ""];
}

/**
 * One line per table: `Table (N rows): columnA, columnB` (every gap of a table carries the same row count).
 *
 * **Design:** pure grouping for the report.
 */
function groupNullOnlyColumns(columns: readonly NullOnlyColumn[]): string[] {
	const byTable = new Map<string, string[]>();
	for (const column of columns) {
		const heading = `${column.tableName} (${String(column.rowCount)} rows)`;
		byTable.set(heading, [...(byTable.get(heading) ?? []), column.columnName]);
	}
	return [...byTable.entries()].map(([heading, columnNames]: [string, string[]]): string => `${heading}: ${columnNames.join(", ")}`);
}

/**
 * The report as the command prints it: counts, then one section per kind of gap, then the verdict.
 *
 * **How to use:** `console.log(formatSeedCoverageReport(report))`.
 * **Where to use:** the product's seed-coverage command.
 * **Design:** pure formatter (SRP — the auditor never prints).
 */
export function formatSeedCoverageReport(report: SeedCoverageReport): string {
	return [
		"Seed coverage check",
		`  Tables checked: ${String(report.tablesChecked)}`,
		`  Nullable columns checked: ${String(report.nullableColumnsChecked)}`,
		`  Enum columns checked: ${String(report.enumColumnsChecked)}`,
		`  Exempted gaps: ${String(report.exemptedGaps.length)}`,
		"",
		...section("Models in schema.prisma but not in the generated client (run `pnpm db:generate`)", report.drift.modelsMissingFromGeneratedClient),
		...section("Models in the generated client but not in schema.prisma (run `pnpm db:generate`)", report.drift.modelsMissingFromSchemaFile),
		...section("Tables in schema.prisma but not in the database (apply migrations / regenerate the client)", report.drift.tablesMissingFromDatabase),
		...section("Tables in the database but not in schema.prisma", report.drift.tablesMissingFromSchema),
		...section("Columns in schema.prisma but not in the database", report.drift.columnsMissingFromDatabase),
		...section("Columns in the database but not in schema.prisma", report.drift.columnsMissingFromSchema),
		...section("Empty tables (seed at least one realistic row)", report.emptyTables),
		...section("Nullable columns that are NULL in every row (seed a real value)", groupNullOnlyColumns(report.nullOnlyColumns)),
		...section(
			"Enum values no row holds (seed a row in that state)",
			report.missingEnumValues.map((gap: MissingEnumValue): string => `${columnKey(gap.tableName, gap.columnName)} = ${gap.value}`),
		),
		...section(
			"Tables below their minimum rows",
			report.belowMinimumTables.map((table: BelowMinimumTable): string => `${table.tableName}: ${String(table.rowCount)} rows, at least ${String(table.minimum)} expected`),
		),
		...section("Minimum-rows entries naming no table (rename or remove them)", report.unknownMinimumTables),
		...section("Stale exemptions (remove them)", report.staleExemptions),
		isCovered(report)
			? "Every table has rows, every nullable column holds a value, every enum value is seeded and every volume minimum is met."
			: "Seed coverage gaps detected — extend the seed.",
	].join("\n");
}
