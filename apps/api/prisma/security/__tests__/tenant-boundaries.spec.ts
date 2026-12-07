import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, expectTypeOf, it } from "vitest";

import { TENANT_BOUNDARY_EXEMPT_TABLES, TENANT_TABLE } from "../../../src/platform/infrastructure/database/database-security-names";
import { parsePrismaSchemaModels, PolicyDeclarationError, tenantBoundaryCondition, type ResolvedTenantBoundary, type TenantBoundary } from "@kit/rls";

import { POLICIES_SQL_PATH, renderPolicies, renderSecurityFiles } from "../generator";
import { derivedTenantBoundaryMode, planTenantBoundaries, renderTenantBoundary, tenantBoundaryName, UNBOUND_ADMISSION } from "../generator/tenant-boundary";
import { TABLE_POLICIES, type PolicyDeclaration } from "../table-policies";
import { COLUMN_TENANT_BOUNDARIES, TENANT_BOUNDARIES, type TenantTable } from "../tenant-boundaries";

const apiDir = resolve(import.meta.dirname, "..", "..", "..");
const models = parsePrismaSchemaModels(readFileSync(resolve(apiDir, "prisma", "schema.prisma"), "utf8"));
const NO_PLATFORM_ROWS: ReadonlySet<string> = new Set<string>();

const memberOnly: readonly PolicyDeclaration[] = [
	{ name: "read", rule: "permissionRead", resource: "REWARD", action: "READ", column: "tenantId" },
	{ name: "system", rule: "system" },
	{ name: "retention", rule: "roleRead", to: "app_retention" },
];

describe("the tenant boundary declarations", () => {
	it("list every table with a tenantId column, and nothing else", () => {
		const tenantTables = models.filter((model) => model.hasTenantId).map((model) => model.tableName);
		expect(Object.keys(TENANT_BOUNDARIES).toSorted()).toStrictEqual(tenantTables.toSorted());
		expectTypeOf<TenantTable>().toEqualTypeOf<keyof typeof TENANT_BOUNDARIES>();
	});

	it("give every override, exemption and column boundary a written reason", () => {
		const reasons = Object.values(TENANT_BOUNDARIES).flatMap((boundary: TenantBoundary): string[] => {
			if (boundary === "derived") {
				return [];
			}
			return ["exempt" in boundary ? boundary.exempt : boundary.reason];
		});
		expect(reasons.every((reason) => reason.trim().length > 0)).toBe(true);
		expect(COLUMN_TENANT_BOUNDARIES.Tenant.reason.length).toBeGreaterThan(0);
	});

	it("put a boundary on every tenant table and on Tenant itself in the generated SQL", () => {
		const sql = readFileSync(resolve(apiDir, POLICIES_SQL_PATH), "utf8");
		for (const table of [...Object.keys(TENANT_BOUNDARIES), "Tenant"]) {
			expect(sql, table).toContain(`CREATE POLICY ${tenantBoundaryName(table)} ON public."${table}"\n  AS RESTRICTIVE`);
		}
	});
});

describe("tenantBoundaryName", () => {
	it("is the table in snake case with _tenant_boundary", () => {
		expect(tenantBoundaryName("WebhookEndpoint")).toBe("webhook_endpoint_tenant_boundary");
		expect(tenantBoundaryName("Tenant")).toBe("tenant_tenant_boundary");
		expect(tenantBoundaryName("TenantKybFile")).toBe("tenant_kyb_file_tenant_boundary");
	});
});

describe("tenantBoundaryCondition", () => {
	const bypass = "(SELECT app_rls_bypass_on('T'))";
	const current = "(SELECT app_current_tenant_id())";

	it("bound: bypass, no tenant bound, or the bound tenant", () => {
		expect(tenantBoundaryCondition("T", "tenantId", "bound")).toBe(`${bypass} OR ${current} IS NULL OR "tenantId" = ${current}`);
	});

	it("boundOrPlatform: also a row without a tenant", () => {
		expect(tenantBoundaryCondition("T", "tenantId", "boundOrPlatform")).toBe(`${bypass} OR ${current} IS NULL OR "tenantId" IS NULL OR "tenantId" = ${current}`);
	});

	it("bindingRequired: bypass, or a bound tenant that is the row's", () => {
		expect(tenantBoundaryCondition("T", "tenantId", "bindingRequired")).toBe(`${bypass} OR (${current} IS NOT NULL AND "tenantId" = ${current})`);
	});

	it("bindingRequiredOrPlatform: also a row without a tenant", () => {
		expect(tenantBoundaryCondition("T", "id", "bindingRequiredOrPlatform")).toBe(`${bypass} OR "id" IS NULL OR (${current} IS NOT NULL AND "id" = ${current})`);
	});

	it("refuses a column name it would have to quote", () => {
		expect(() => tenantBoundaryCondition("T", 'tenantId" OR true --', "bound")).toThrow(PolicyDeclarationError);
	});
});

describe("renderTenantBoundary", () => {
	const derived: ResolvedTenantBoundary = { table: "WebhookEndpoint", column: "tenantId", mode: "bound", overrideReason: null };

	it("renders an idempotent RESTRICTIVE policy for app_runtime, checking reads and writes alike", () => {
		const sql = renderTenantBoundary(derived);
		expect(sql.split("\n")).toStrictEqual([
			'DROP POLICY IF EXISTS webhook_endpoint_tenant_boundary ON public."WebhookEndpoint";',
			'CREATE POLICY webhook_endpoint_tenant_boundary ON public."WebhookEndpoint"',
			"  AS RESTRICTIVE",
			"  FOR ALL",
			"  TO app_runtime",
			`  USING (${tenantBoundaryCondition("WebhookEndpoint", "tenantId", "bound")})`,
			`  WITH CHECK (${tenantBoundaryCondition("WebhookEndpoint", "tenantId", "bound")});`,
		]);
	});

	it("writes an override's reason above it", () => {
		const sql = renderTenantBoundary({ ...derived, mode: "bindingRequired", overrideReason: "members only" });
		expect(sql.startsWith("-- bindingRequired, not the derived mode: members only\n")).toBe(true);
	});
});

describe("derivedTenantBoundaryMode", () => {
	it("requires a bound tenant when only members, API keys, system operations and other roles reach the table", () => {
		expect(derivedTenantBoundaryMode(memberOnly, false)).toBe("bindingRequired");
		expect(derivedTenantBoundaryMode([...memberOnly, { name: "key", rule: "apiKeyRead", column: "tenantId" }], false)).toBe("bindingRequired");
	});

	it("keeps `bound` when a public, owner or trigger rule can admit a session with no tenant bound", () => {
		expect(derivedTenantBoundaryMode([...memberOnly, { name: "public", rule: "readableByAll" }], false)).toBe("bound");
		expect(derivedTenantBoundaryMode([...memberOnly, { name: "own", rule: "ownerRead", column: "userId" }], false)).toBe("bound");
		expect(derivedTenantBoundaryMode([{ name: "capture", rule: "triggerInsert" }], false)).toBe("bound");
	});

	it("ignores a public rule that is for another role: the boundary is app_runtime's", () => {
		expect(derivedTenantBoundaryMode([...memberOnly, { name: "consumer", rule: "readableByAll", to: "analytics_consumer" }], false)).toBe("bindingRequired");
		expect(derivedTenantBoundaryMode([...memberOnly, { name: "runtime", rule: "readableByAll", to: "app_runtime" }], false)).toBe("bound");
	});

	it("lets a table's platform-wide rows (no tenant) through in either mode", () => {
		expect(derivedTenantBoundaryMode(memberOnly, true)).toBe("bindingRequiredOrPlatform");
		expect(derivedTenantBoundaryMode([{ name: "public", rule: "readableByAll" }], true)).toBe("boundOrPlatform");
	});

	it("decides every rule the generator knows", () => {
		const kinds = new Set(Object.values(UNBOUND_ADMISSION));
		expect([...kinds].toSorted()).toStrictEqual(["anyone", "apiKey", "dedicatedRole", "member", "owner", "system", "trigger"]);
	});
});

describe("planTenantBoundaries", () => {
	const policies: Readonly<Record<string, readonly PolicyDeclaration[]>> = { A: memberOnly, B: memberOnly, C: memberOnly, D: memberOnly };

	it("derives, overrides and exempts as declared, and adds the column boundaries", () => {
		const plan = planTenantBoundaries(
			policies,
			new Set(["B"]),
			{ A: "derived", B: "derived", C: { mode: "bound", reason: "switcher" }, D: { exempt: "never tenant data" } },
			{
				Tenant: { column: "id", mode: "bound", reason: "own record" },
			},
		);
		expect(plan.boundaries).toStrictEqual([
			{ table: "A", column: "tenantId", mode: "bindingRequired", overrideReason: null },
			{ table: "B", column: "tenantId", mode: "bindingRequiredOrPlatform", overrideReason: null },
			{ table: "C", column: "tenantId", mode: "bound", overrideReason: "switcher" },
			{ table: "Tenant", column: "id", mode: "bound", overrideReason: "own record" },
		]);
		expect(plan.exemptions).toStrictEqual([{ table: "D", reason: "never tenant data" }]);
	});

	it("derives from no policies at all for a table the list does not have", () => {
		expect(planTenantBoundaries({}, NO_PLATFORM_ROWS, { A: "derived" }, {}).boundaries).toStrictEqual([
			{ table: "A", column: "tenantId", mode: "bindingRequired", overrideReason: null },
		]);
	});

	it("refuses an override, exemption or column boundary without a reason", () => {
		expect(() => planTenantBoundaries(policies, NO_PLATFORM_ROWS, { A: { mode: "bound", reason: " " } }, {})).toThrow(/A's override needs a written reason/u);
		expect(() => planTenantBoundaries(policies, NO_PLATFORM_ROWS, { A: { exempt: "" } }, {})).toThrow(/A's exemption needs a written reason/u);
		expect(() => planTenantBoundaries(policies, NO_PLATFORM_ROWS, {}, { Tenant: { column: "id", mode: "bound", reason: "" } })).toThrow(
			/Tenant's tenant column needs a written reason/u,
		);
	});

	it("plans the real declarations without throwing, one boundary per tenant table plus Tenant", () => {
		const platformRowTables = new Set(models.filter((model) => model.hasOptionalTenantId).map((model) => model.tableName));
		const plan = planTenantBoundaries(TABLE_POLICIES, platformRowTables);
		expect(plan.boundaries.length + plan.exemptions.length).toBe(Object.keys(TENANT_BOUNDARIES).length + Object.keys(COLUMN_TENANT_BOUNDARIES).length);
	});

	it("keeps the boot proof's exemption list equal to the declared exemptions", () => {
		const plan = planTenantBoundaries(TABLE_POLICIES, NO_PLATFORM_ROWS);
		expect([...TENANT_BOUNDARY_EXEMPT_TABLES].toSorted()).toStrictEqual(plan.exemptions.map((exemption) => exemption.table).toSorted());
		expect(TENANT_TABLE).toBe(Object.keys(COLUMN_TENANT_BOUNDARIES).join());
	});
});

describe("renderPolicies with boundaries", () => {
	const tables = { Note: [{ name: "note_system", rule: "system" }] } satisfies Readonly<Record<string, readonly PolicyDeclaration[]>>;
	const boundary: ResolvedTenantBoundary = { table: "Note", column: "tenantId", mode: "bound", overrideReason: null };

	it("writes the boundary after the table's policies and keeps it out of the stale-policy cleanup", () => {
		const sql = renderPolicies(tables, new Set(["Note"]), [boundary]);
		expect(sql.indexOf("CREATE POLICY note_tenant_boundary")).toBeGreaterThan(sql.indexOf("CREATE POLICY note_system"));
		expect(sql).toContain("('Note', 'note_tenant_boundary')");
	});

	it("refuses a boundary for a table the policy list does not have", () => {
		expect(() => renderPolicies(tables, new Set(["Note"]), [{ ...boundary, table: "Other" }])).toThrow(
			/tenant-boundaries.ts names a table table-policies.ts does not list: Other/u,
		);
	});

	it("leaves the boundaries out when none are given", () => {
		expect(renderPolicies(tables, new Set(["Note"]))).not.toContain("tenant_boundary");
	});

	it("plans only the given tables' boundaries when renderSecurityFiles gets its own policy list", () => {
		const knownTables = new Set([...models.map((model) => model.tableName), "Note"]);
		const files = renderSecurityFiles({ operations: {}, knownTables, tablePolicies: tables, triggers: [] });
		const policiesFile = files.find((file) => file.path === POLICIES_SQL_PATH);
		expect(policiesFile?.sql).not.toContain("tenant_boundary");
	});
});
