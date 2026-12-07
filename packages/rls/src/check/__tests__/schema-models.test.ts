import { describe, expect, it } from "vitest";

import { MissingRegexGroupError, namedGroup } from "../regex-groups";
import { collectRlsEnabledTableNames, parsePrismaSchemaModels, schemaSecurityTables } from "../schema-models";

const SCHEMA = `generator client {}

model Tenant {
  id String @id
}

model Reward {
  id         String  @id
  tenantId   String
  locationId String
}

model Template {
  id         String  @id
  tenantId   String?
  locationId String?
}

model Broken
`;

describe("parsePrismaSchemaModels", () => {
	it("reads each model's tenant and location columns, skipping a block without a body", () => {
		expect(parsePrismaSchemaModels(SCHEMA)).toEqual([
			{ tableName: "Tenant", hasTenantId: false, hasOptionalTenantId: false, hasRequiredLocationId: false, hasOptionalLocationId: false },
			{ tableName: "Reward", hasTenantId: true, hasOptionalTenantId: false, hasRequiredLocationId: true, hasOptionalLocationId: false },
			{ tableName: "Template", hasTenantId: true, hasOptionalTenantId: true, hasRequiredLocationId: false, hasOptionalLocationId: true },
		]);
	});

	it("reads a last model whose closing brace is missing to the end of the text", () => {
		expect(parsePrismaSchemaModels("\nmodel Open {\n  tenantId String")).toEqual([
			{ tableName: "Open", hasTenantId: true, hasOptionalTenantId: false, hasRequiredLocationId: false, hasOptionalLocationId: false },
		]);
	});
});

describe("schemaSecurityTables", () => {
	it("gives every table, and the tables whose rows may belong to no tenant", () => {
		expect(schemaSecurityTables(SCHEMA)).toEqual({ knownTables: new Set(["Tenant", "Reward", "Template"]), platformRowTables: new Set(["Template"]) });
	});
});

describe("collectRlsEnabledTableNames", () => {
	it("collects tables from ENABLE statements (qualified or not) and FOREACH arrays", () => {
		const sql = [
			'ALTER TABLE public."Reward" ENABLE ROW LEVEL SECURITY;',
			"ALTER TABLE IF EXISTS public.Plain ENABLE ROW LEVEL SECURITY;",
			'ALTER TABLE "Bare" ENABLE ROW LEVEL SECURITY;',
			"FOREACH t IN ARRAY ARRAY['One', 'Two'] LOOP",
			"FOREACH t IN ARRAY ARRAY[] LOOP",
		].join("\n");

		expect(collectRlsEnabledTableNames(sql)).toEqual(new Set(["Reward", "Plain", "Bare", "One", "Two"]));
	});
});

describe("namedGroup", () => {
	it("returns the group's text", () => {
		const match = /(?<word>\w+)/.exec("hello");
		expect(match === null ? null : namedGroup(match, "word")).toBe("hello");
	});

	it("throws when the pattern has no such group, or none at all", () => {
		const optional = /(?<a>x)?y/.exec("y");
		const plain = /y/.exec("y");

		expect((): string => (optional === null ? "" : namedGroup(optional, "a"))).toThrow(MissingRegexGroupError);
		expect((): string => (plain === null ? "" : namedGroup(plain, "a"))).toThrow('The match has no group "a"');
	});
});
