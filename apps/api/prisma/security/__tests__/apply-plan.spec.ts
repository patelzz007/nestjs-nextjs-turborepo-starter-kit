import { resolve } from "node:path";
import { buildRlsApplyPlan } from "@kit/rls";
import { describe, expect, it } from "vitest";

import { RLS_APPLY_LAYOUT } from "../apply.js";
import { GENERATED_SQL_PATHS } from "../generator/index.js";

const apiDir = resolve(import.meta.dirname, "..", "..", "..");

// How the plan is validated (stray files, helpers and roles used before they exist): @kit/rls's apply-plan tests.
describe("RLS apply plan", () => {
	it("applies exactly the generated files, in the generator's order", () => {
		expect(RLS_APPLY_LAYOUT).toEqual({ folder: "prisma/rls", order: GENERATED_SQL_PATHS });
		expect(GENERATED_SQL_PATHS).toEqual([
			"prisma/rls/01-roles.sql",
			"prisma/rls/02-functions.sql",
			"prisma/rls/03-triggers.sql",
			"prisma/rls/04-policies.sql",
			"prisma/rls/05-grants.sql",
		]);
	});

	it("accepts the shipped files: disk matches the plan and every helper and role is defined before use", () => {
		expect(buildRlsApplyPlan(apiDir, RLS_APPLY_LAYOUT)).toEqual(GENERATED_SQL_PATHS.map((path: string): string => resolve(apiDir, path)));
	});
});
