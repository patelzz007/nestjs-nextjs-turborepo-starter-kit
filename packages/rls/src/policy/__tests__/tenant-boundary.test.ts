import { describe, expect, it } from "vitest";

import { checked, checkedTable, SAFE_IDENTIFIER } from "../checked";
import { permitted } from "../permission-check";
import { bothWays, PolicyDeclarationError, systemBypass } from "../policy-clauses";
import {
	derivedTenantBoundaryMode,
	planTenantBoundaries,
	renderTenantBoundary,
	tenantBoundaryCondition,
	type BoundaryPolicy,
	type TenantBoundaryDeclarations,
	type TenantBoundaryOptions,
	type TenantBoundaryPlan,
} from "../tenant-boundary";

type Rule = "public" | "member" | "system";

const OPTIONS: TenantBoundaryOptions<Rule> = {
	role: "app_runtime",
	policyName: (table: string): string => `${table.toLowerCase()}_tenant_boundary`,
	admission: { public: "anyone", member: "member", system: "system" },
};

const BYPASS = "(SELECT app_rls_bypass_on('Post'))";
const CURRENT = "(SELECT app_current_tenant_id())";

describe("policy building blocks", () => {
	it("checks values before they are interpolated", () => {
		expect(checked("ok_1", SAFE_IDENTIFIER, "name")).toBe("ok_1");
		expect((): string => checked("bad name", SAFE_IDENTIFIER, "name")).toThrow(new PolicyDeclarationError("Unsafe name: bad name"));
		expect(checkedTable("Post")).toBe("Post");
		expect(new PolicyDeclarationError("x").name).toBe("PolicyDeclarationError");
	});

	it("reads and writes with the same condition, and bypasses only through the table's own scope", () => {
		expect(bothWays("a")).toEqual({ using: "a", withCheck: "a" });
		expect(systemBypass("Post")).toBe(BYPASS);
	});

	it("asks the permitted tenants once per statement, and the permitted stores for a store-scoped row", () => {
		expect(permitted("POST", "READ", '"tenantId"')).toBe(`"tenantId" = ANY ((SELECT app_permitted_tenants('POST', 'READ'))::text[])`);
		const scoped = permitted("POST", "READ", '"tenantId"', '"storeId"');
		expect(scoped).toContain(`CASE WHEN "storeId" IS NULL THEN "tenantId" = ANY`);
		expect(scoped).toContain(`("tenantId" || '|' || "storeId") = ANY ((SELECT app_permitted_stores('POST', 'READ'))::text[])`);
	});
});

describe("derivedTenantBoundaryMode", () => {
	const policy = (rule: Rule, to?: string): BoundaryPolicy<Rule> => ({ rule, to });

	it("keeps `bound` when a request-role rule admits the unbound public, owners or triggers", () => {
		expect(derivedTenantBoundaryMode([policy("member"), policy("public")], false, OPTIONS)).toBe("bound");
		expect(derivedTenantBoundaryMode([policy("public", "app_runtime")], true, OPTIONS)).toBe("boundOrPlatform");
	});

	it("requires a binding when only members and system operations reach the table, or the public path is another role's", () => {
		expect(derivedTenantBoundaryMode([policy("member"), policy("system")], false, OPTIONS)).toBe("bindingRequired");
		expect(derivedTenantBoundaryMode([policy("public", "app_backup")], true, OPTIONS)).toBe("bindingRequiredOrPlatform");
	});
});

describe("tenantBoundaryCondition", () => {
	it("renders each mode", () => {
		expect(tenantBoundaryCondition("Post", "tenantId", "bound")).toBe(`${BYPASS} OR ${CURRENT} IS NULL OR "tenantId" = ${CURRENT}`);
		expect(tenantBoundaryCondition("Post", "tenantId", "boundOrPlatform")).toBe(`${BYPASS} OR ${CURRENT} IS NULL OR "tenantId" IS NULL OR "tenantId" = ${CURRENT}`);
		expect(tenantBoundaryCondition("Post", "tenantId", "bindingRequired")).toBe(`${BYPASS} OR (${CURRENT} IS NOT NULL AND "tenantId" = ${CURRENT})`);
		expect(tenantBoundaryCondition("Post", "id", "bindingRequiredOrPlatform")).toBe(`${BYPASS} OR "id" IS NULL OR (${CURRENT} IS NOT NULL AND "id" = ${CURRENT})`);
	});

	it("refuses an unsafe tenant column", () => {
		expect((): string => tenantBoundaryCondition("Post", 'x"', "bound")).toThrow("Unsafe tenant column");
	});
});

describe("renderTenantBoundary", () => {
	it("renders a RESTRICTIVE policy for the request role, with the override's reason when there is one", () => {
		const derived = renderTenantBoundary({ table: "Post", column: "tenantId", mode: "bound", overrideReason: null }, OPTIONS);
		const overridden = renderTenantBoundary({ table: "Post", column: "tenantId", mode: "bound", overrideReason: "public profiles" }, OPTIONS);

		expect(
			derived.startsWith(
				'DROP POLICY IF EXISTS post_tenant_boundary ON public."Post";\nCREATE POLICY post_tenant_boundary ON public."Post"\n  AS RESTRICTIVE\n  FOR ALL\n  TO app_runtime',
			),
		).toBe(true);
		expect(overridden.startsWith("-- bound, not the derived mode: public profiles\n")).toBe(true);
	});
});

describe("planTenantBoundaries", () => {
	it("derives, overrides, exempts and adds the column boundaries", () => {
		const plan = planTenantBoundaries(
			{
				tablePolicies: { Post: [{ rule: "public" }] },
				platformRowTables: new Set(["Note"]),
				declarations: { Post: "derived", Note: "derived", Order: { mode: "bound", reason: "receipts" }, Log: { exempt: "platform log" } },
				columnBoundaries: { Tenant: { column: "id", mode: "bindingRequired", reason: "its own id" } },
			},
			OPTIONS,
		);

		expect(plan.boundaries).toEqual([
			{ table: "Post", column: "tenantId", mode: "bound", overrideReason: null },
			{ table: "Note", column: "tenantId", mode: "bindingRequiredOrPlatform", overrideReason: null },
			{ table: "Order", column: "tenantId", mode: "bound", overrideReason: "receipts" },
			{ table: "Tenant", column: "id", mode: "bindingRequired", overrideReason: "its own id" },
		]);
		expect(plan.exemptions).toEqual([{ table: "Log", reason: "platform log" }]);
	});

	it("refuses an override, an exemption or a column boundary without a written reason", () => {
		const plan = (
			declarations: TenantBoundaryDeclarations<Rule>["declarations"],
			columnBoundaries: TenantBoundaryDeclarations<Rule>["columnBoundaries"] = {},
		): TenantBoundaryPlan => planTenantBoundaries({ tablePolicies: {}, platformRowTables: new Set<string>(), declarations, columnBoundaries }, OPTIONS);

		expect((): TenantBoundaryPlan => plan({ Order: { mode: "bound", reason: " " } })).toThrow("tenant-boundaries.ts: Order's override needs a written reason");
		expect((): TenantBoundaryPlan => plan({ Log: { exempt: "" } })).toThrow("Log's exemption needs a written reason");
		expect((): TenantBoundaryPlan => plan({}, { Tenant: { column: "id", mode: "bound", reason: "" } })).toThrow("Tenant's tenant column needs a written reason");
	});
});
