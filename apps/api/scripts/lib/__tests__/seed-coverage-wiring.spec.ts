import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { listSchemaFileModelNames, parseExemptions, schemaTablesFromDmmf } from "@kit/seed-coverage";
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";

import { SEED_COVERAGE_EXEMPTIONS, SOFT_DELETE_COLUMNS } from "../../../prisma/seed/coverage-exemptions.js";
import { SEED_MINIMUM_ROWS, SEED_VOLUME } from "../../../prisma/seed/volume.js";

// The checker is @kit/seed-coverage (tested there). These pin what is this API's: its schema, its exemption list,
// its soft-delete pair and its volume minimums.

const SCHEMA_FILE: string = resolve(dirname(fileURLToPath(import.meta.url)), "../../../prisma/schema.prisma");

describe("the API's seed-coverage inputs", () => {
	it("keeps the committed exemption list valid (reasons, identifiers, no duplicates)", () => {
		expect(parseExemptions(SEED_COVERAGE_EXEMPTIONS)).toHaveLength(SEED_COVERAGE_EXEMPTIONS.length);
	});

	it("names the base model's soft-delete pair", () => {
		expect(SOFT_DELETE_COLUMNS).toStrictEqual(["deletedAt", "deletedBy"]);
	});

	it("derives the committed minimums from the seed volume and names real schema tables", () => {
		const tableNames = new Set(schemaTablesFromDmmf(Prisma.dmmf.datamodel.models).map((table) => table.tableName));

		expect(SEED_MINIMUM_ROWS).toEqual({
			Product: SEED_VOLUME.products,
			SampleCategory: SEED_VOLUME.categories,
			User: SEED_VOLUME.extraUsers,
			Reward: SEED_VOLUME.rewardsPerNetworkLocation,
		});
		expect(Object.keys(SEED_MINIMUM_ROWS).filter((name: string): boolean => !tableNames.has(name))).toEqual([]);
	});

	it("covers every model declared in schema.prisma (the generated client is current)", () => {
		const fileModels = listSchemaFileModelNames(readFileSync(SCHEMA_FILE, "utf8"));
		const dmmfModels = schemaTablesFromDmmf(Prisma.dmmf.datamodel.models).map((table) => table.modelName);

		expect(fileModels.length).toBeGreaterThan(0);
		expect([...dmmfModels].sort()).toEqual([...fileModels].sort());
	});
});
