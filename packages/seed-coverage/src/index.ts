// @kit/seed-coverage — "every table, every nullable column, every enum value is seeded" for any Prisma + Postgres
// product: the auditor (over a catalog port), its report and formatter, the schema-vs-database drift check, and the
// exemption schema. The Postgres catalog reader is in `./pg`.
export { MIN_EXEMPTION_REASON_LENGTH, SeedCoverageExemptionSchema, type SeedCoverageExemption } from "./exemptions";
export {
	formatSeedCoverageReport,
	groupCatalogColumns,
	hasDrift,
	isCovered,
	listSchemaFileModelNames,
	parseExemptions,
	PRISMA_MIGRATIONS_TABLE,
	reconcileSchemaWithCatalog,
	schemaTablesFromDmmf,
	SeedCoverageAuditor,
	type BelowMinimumTable,
	type CatalogColumn,
	type DmmfFieldShape,
	type DmmfModelShape,
	type EnumColumn,
	type MissingEnumValue,
	type NullOnlyColumn,
	type SchemaCatalogDrift,
	type SchemaTable,
	type SeedCoverageAuditorOptions,
	type SeedCoverageCatalog,
	type SeedCoverageReport,
	type SeedCoverageSchema,
	type TableMeasurement,
} from "./seed-coverage";
