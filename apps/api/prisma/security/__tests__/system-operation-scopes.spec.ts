import { findUnknownScopeTables } from "@kit/rls";
import { describe, expect, it } from "vitest";

import { SYSTEM_OPERATIONS } from "../../../src/prisma/system-operation.registry";
import { listAllManifestTables } from "../manifest-index";

// How the scopes render: @kit/rls. That the committed prisma/rls/02-functions.sql carries the registry's current
// scopes: generated-sql.spec.ts.
describe("system-operation scopes", () => {
	it("names only tables the RLS manifest knows in the shipped registry", () => {
		expect(findUnknownScopeTables(SYSTEM_OPERATIONS, new Set(listAllManifestTables()))).toEqual([]);
	});
});
