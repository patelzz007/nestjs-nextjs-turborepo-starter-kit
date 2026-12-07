import { describe, expect, it } from "vitest";

import { buildSecurityManifest, renderSecurityManifest, SECURITY_MANIFEST_VERSION, type SecurityManifestInputs } from "../security-manifest";

const INPUTS: SecurityManifestInputs = {
	generatedBy: "db/security — make security",
	roles: ["app_runtime", "app_backup"],
	runtimeRole: "app_runtime",
	unfilteredPrivileges: ["TRUNCATE"],
	withheldPrivileges: [{ table: "AuditLog", privileges: ["UPDATE", "DELETE"] }],
	boundaries: [
		{ table: "Tenant", column: "id", mode: "bindingRequired", overrideReason: "its own id" },
		{ table: "Post", column: "tenantId", mode: "bound", overrideReason: null },
	],
	boundaryPolicyName: (table: string): string => `${table.toLowerCase()}_tenant_boundary`,
	boundaryRole: "app_runtime",
	tenantBoundaryExemptions: ["Zeta", "Alpha"],
	pooledLoginRole: "app_pooled_login",
};

describe("the security manifest", () => {
	it("lists the tenant tables sorted, each with its policy, role, condition and whether it needs a tenant-leading index", () => {
		const manifest = buildSecurityManifest(INPUTS);

		expect(manifest.version).toBe(SECURITY_MANIFEST_VERSION);
		expect(manifest.tenantTables.map((table) => [table.table, table.policy, table.role, table.requiresLeadingIndex])).toEqual([
			["Post", "post_tenant_boundary", "app_runtime", true],
			["Tenant", "tenant_tenant_boundary", "app_runtime", false],
		]);
		expect(manifest.tenantTables.at(0)?.condition).toContain(`"tenantId" = (SELECT app_current_tenant_id())`);
		expect(manifest.tenantBoundaryExemptions).toEqual(["Alpha", "Zeta"]);
		expect(manifest.pooledLogin).toEqual({ role: "app_pooled_login", memberOf: "app_runtime", defaultRole: "app_runtime" });
		expect(manifest.roles).toEqual(["app_runtime", "app_backup"]);
		expect(manifest.unfilteredPrivileges).toEqual(["TRUNCATE"]);
		expect(manifest.withheldPrivileges).toEqual(INPUTS.withheldPrivileges);
	});

	it("renders two-space JSON with a final newline, the same bytes every time", () => {
		const text = renderSecurityManifest(INPUTS);

		expect(text).toBe(`${JSON.stringify(buildSecurityManifest(INPUTS), null, 2)}\n`);
		expect(renderSecurityManifest(INPUTS)).toBe(text);
	});
});
