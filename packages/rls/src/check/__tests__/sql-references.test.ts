import { describe, expect, it } from "vitest";

import { findStaleGeneratedFiles } from "../generated-files";
import { findUnknownReferences, readSchemaColumns } from "../sql-references";

const SCHEMA = `
model Membership {
  id       String @id
  userId   String
  tenantId String
}

model Tenant {
  id     String @id
  status String
}
`;

const COLUMNS = readSchemaColumns(SCHEMA);

describe("readSchemaColumns", () => {
	it("reads each model's field names", () => {
		expect(COLUMNS).toEqual(
			new Map([
				["Membership", new Set(["id", "userId", "tenantId"])],
				["Tenant", new Set(["id", "status"])],
			]),
		);
	});
});

describe("findUnknownReferences", () => {
	it("accepts SQL that names only real tables and columns, quoted or bare, aliased or not", () => {
		const sql = `SELECT 1 FROM public."Membership" m JOIN public."Tenant" AS t ON t.id = m."tenantId"
			WHERE m."userId" = 'x.y' AND "Tenant"."status" = 'ACTIVE' -- m."nope" in a comment`;

		expect(findUnknownReferences(sql, COLUMNS)).toEqual([]);
	});

	it("names an unknown table, an unknown aliased column and an unknown table-qualified column", () => {
		const sql = `SELECT 1 FROM public."Ghost" g, public."Membership" m WHERE m."role" = 'x' AND "Tenant"."plan" = 'x'`;

		expect(findUnknownReferences(sql, COLUMNS)).toEqual([
			{ reference: 'public."Ghost"', problem: "no table Ghost" },
			{ reference: 'm."role"', problem: "no column role on Membership" },
			{ reference: '"Tenant"."plan"', problem: "no column plan on Tenant" },
		]);
	});

	it("does not read a keyword after a table as an alias, nor check a qualifier that is no alias or no known table", () => {
		const sql = `select 1 from public."Membership" where x.anything = 1 and "Elsewhere"."col" = 1`;

		expect(findUnknownReferences(sql, COLUMNS)).toEqual([]);
	});

	it("checks a one-off rule's bare columns against its own table and the tables it names", () => {
		const policy = `"tenantId" = (SELECT t."id" FROM public."Tenant" t WHERE "status" = 'x') AND "missing" IS NULL AND "Membership" IS NOT NULL`;

		expect(findUnknownReferences(policy, COLUMNS, "Membership")).toEqual([{ reference: '"missing"', problem: "no column missing on Membership or Tenant" }]);
		expect(findUnknownReferences('"missing" IS NULL', COLUMNS)).toEqual([]);
	});
});

describe("findStaleGeneratedFiles", () => {
	it("names the files whose committed text differs, or that are not committed", () => {
		const committed = new Map([
			["a.sql", "same"],
			["b.sql", "old"],
		]);

		expect(
			findStaleGeneratedFiles(
				[
					{ path: "a.sql", sql: "same" },
					{ path: "b.sql", sql: "new" },
					{ path: "c.sql", sql: "fresh" },
				],
				(path: string): string | undefined => committed.get(path),
			),
		).toEqual(["b.sql", "c.sql"]);
	});
});
