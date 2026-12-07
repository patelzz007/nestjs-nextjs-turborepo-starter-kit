import { describe, expect, it } from "vitest";

import { buildRlsApplyPlan, renderPolicies, renderSecurityManifest, sql, tenantBoundaryCondition } from "../index";

describe("the package entry", () => {
	it("exposes the generator, the boundary, the manifest and the apply plan", () => {
		expect(sql`SELECT 1`).toBe("SELECT 1");
		expect(tenantBoundaryCondition("T", "tenantId", "bound")).toContain("app_rls_bypass_on('T')");
		expect(renderPolicies).toBeTypeOf("function");
		expect(renderSecurityManifest).toBeTypeOf("function");
		expect(buildRlsApplyPlan).toBeTypeOf("function");
	});
});
