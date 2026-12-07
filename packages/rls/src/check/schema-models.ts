import { namedGroup } from "./regex-groups";

/**
 * What the security tools read from a Prisma schema and from generated security SQL. Tables are named exactly like
 * their models (the schema maps none).
 */

/** One model of the schema, with the columns tenancy and location scoping depend on. */
export interface PrismaTableModel {
	readonly tableName: string;
	readonly hasTenantId: boolean;
	/** `tenantId String?`: a row may belong to no tenant (a platform-wide row), which the tenant boundary keeps reachable. */
	readonly hasOptionalTenantId: boolean;
	readonly hasRequiredLocationId: boolean;
	readonly hasOptionalLocationId: boolean;
}

/**
 * Every model of the schema, in schema order.
 *
 * **How to use:** `parsePrismaSchemaModels(schemaText).filter((model) => model.hasTenantId)`.
 * **Where to use:** security tools and tests that need the tenancy shape of each table.
 * **Design:** pure parser (string in, records out).
 */
export function parsePrismaSchemaModels(schemaContent: string): PrismaTableModel[] {
	const models: PrismaTableModel[] = [];
	const modelBlocks = schemaContent.split(/\nmodel\s+/).slice(1);

	for (const block of modelBlocks) {
		const header = /^(?<name>\w+)\s*\{/.exec(block);
		if (header === null) {
			continue;
		}
		const tableName = namedGroup(header, "name");
		const bodyEnd = block.indexOf("\n}");
		const body = bodyEnd === -1 ? block : block.slice(0, bodyEnd);

		models.push({
			tableName,
			hasTenantId: /\n\s*tenantId\s+String/.test(body),
			hasOptionalTenantId: /\n\s*tenantId\s+String\?/.test(body),
			hasRequiredLocationId: /\n\s*locationId\s+String(?!\?)\b/.test(body),
			hasOptionalLocationId: /\n\s*locationId\s+String\?/.test(body),
		});
	}

	return models;
}

/** What the security generator reads from the schema: every table, and those whose rows may belong to no tenant. */
export interface SchemaSecurityTables {
	readonly knownTables: ReadonlySet<string>;
	readonly platformRowTables: ReadonlySet<string>;
}

/**
 * The generator's schema inputs, read one way for generating, checking and the tests.
 *
 * **How to use:** `const { knownTables, platformRowTables } = schemaSecurityTables(schemaText)`.
 * **Where to use:** the product's security generator and its tests.
 * **Design:** one derivation shared by every caller (DRY: no drift between generate and check).
 */
export function schemaSecurityTables(schemaContent: string): SchemaSecurityTables {
	const models = parsePrismaSchemaModels(schemaContent);
	return {
		knownTables: new Set(models.map((model: PrismaTableModel): string => model.tableName)),
		platformRowTables: new Set(models.filter((model: PrismaTableModel): boolean => model.hasOptionalTenantId).map((model: PrismaTableModel): string => model.tableName)),
	};
}

/**
 * Every table the SQL enables row-level security on: `ALTER TABLE … ENABLE ROW LEVEL SECURITY` or a `FOREACH … IN ARRAY ARRAY[…]` loop.
 *
 * **How to use:** `collectRlsEnabledTableNames(policiesSql)` compared with the schema's tables.
 * **Where to use:** a product test proving every table has RLS on.
 * **Design:** pure scanner.
 */
export function collectRlsEnabledTableNames(rlsSqlContent: string): Set<string> {
	const tables = new Set<string>();

	const arrayPattern = /FOREACH\s+\w+\s+IN\s+ARRAY\s+ARRAY\[(?<inner>[\s\S]*?)\]/g;
	for (const match of rlsSqlContent.matchAll(arrayPattern)) {
		for (const item of namedGroup(match, "inner").matchAll(/'(?<table>[^']+)'/g)) {
			tables.add(namedGroup(item, "table"));
		}
	}

	const alterPatterns: readonly RegExp[] = [
		/ALTER TABLE(?: IF EXISTS)? public\."?(?<tableName>\w+)"? ENABLE ROW LEVEL SECURITY/g,
		/ALTER TABLE "?(?<tableName>\w+)"? ENABLE ROW LEVEL SECURITY/g,
	];
	for (const pattern of alterPatterns) {
		for (const match of rlsSqlContent.matchAll(pattern)) {
			tables.add(namedGroup(match, "tableName"));
		}
	}

	return tables;
}
