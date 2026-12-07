import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { schemaSecurityTables, SECURITY_MANIFEST_VERSION, tenantBoundaryCondition, type ResolvedTenantBoundary } from "@kit/rls";
import { describe, expect, it } from "vitest";

import { DATABASE_ROLE_NAMES, UNFILTERED_PRIVILEGES } from "../../../src/platform/infrastructure/database/database-security-names";
import { buildSecurityManifest, POOLED_LOGIN_ROLE, renderSecurityManifest, SECURITY_MANIFEST_PATH } from "../generator/manifest";
import { planTenantBoundaries } from "../generator/tenant-boundary";
import { TABLE_POLICIES } from "../table-policies";
import { listWithheldPrivileges } from "../withheld-privileges";

const apiDir = resolve(import.meta.dirname, "..", "..", "..");
const schema = readFileSync(resolve(apiDir, "prisma", "schema.prisma"), "utf8");

const boundaries: readonly ResolvedTenantBoundary[] = [
	{ table: "Zeta", column: "tenantId", mode: "bindingRequired", overrideReason: null },
	{ table: "Tenant", column: "id", mode: "bound", overrideReason: "own record" },
];

describe("the security manifest (prisma/rls/manifest.json)", () => {
	it("describes the declared roles, privileges and every tenant boundary, sorted by table", () => {
		const manifest = buildSecurityManifest(boundaries);
		expect(manifest.version).toBe(SECURITY_MANIFEST_VERSION);
		expect(manifest.roles).toStrictEqual([...DATABASE_ROLE_NAMES]);
		expect(manifest.runtimeRole).toBe("app_runtime");
		expect(manifest.unfilteredPrivileges).toStrictEqual([...UNFILTERED_PRIVILEGES]);
		expect(manifest.withheldPrivileges).toStrictEqual(listWithheldPrivileges());
		expect(manifest.tenantBoundaryExemptions).toStrictEqual([]);
		expect(manifest.pooledLogin).toStrictEqual({ role: POOLED_LOGIN_ROLE, memberOf: "app_runtime", defaultRole: "app_runtime" });
		expect(manifest.tenantTables).toStrictEqual([
			{
				table: "Tenant",
				column: "id",
				mode: "bound",
				policy: "tenant_tenant_boundary",
				role: "app_runtime",
				condition: tenantBoundaryCondition("Tenant", "id", "bound"),
				requiresLeadingIndex: false,
			},
			{
				table: "Zeta",
				column: "tenantId",
				mode: "bindingRequired",
				policy: "zeta_tenant_boundary",
				role: "app_runtime",
				condition: tenantBoundaryCondition("Zeta", "tenantId", "bindingRequired"),
				requiresLeadingIndex: true,
			},
		]);
	});

	it("renders two-space JSON with a final newline, the same bytes every time", () => {
		const rendered = renderSecurityManifest(boundaries);
		expect(rendered.endsWith("}\n")).toBe(true);
		expect(rendered).toBe(renderSecurityManifest([...boundaries].toReversed()));
		expect(rendered).toContain('\n  "version": 1,');
	});

	it("is committed exactly as the declarations render it", () => {
		const { platformRowTables } = schemaSecurityTables(schema);
		const plan = planTenantBoundaries(TABLE_POLICIES, platformRowTables);
		expect(readFileSync(resolve(apiDir, SECURITY_MANIFEST_PATH), "utf8")).toBe(renderSecurityManifest(plan.boundaries));
	});
});

/** The model blocks of schema.prisma: name and body. */
function modelBlocks(source: string): readonly { readonly name: string; readonly body: string }[] {
	const blocks: { name: string; body: string }[] = [];
	const pattern = /\nmodel (?<name>\w+) \{(?<body>[\s\S]*?)\n\}/g;
	for (let match = pattern.exec(source); match !== null; match = pattern.exec(source)) {
		const { name, body } = match.groups ?? {};
		if (name !== undefined && body !== undefined) {
			blocks.push({ name, body });
		}
	}
	return blocks;
}

describe("B.5: every tenant table is indexed by its tenant first", () => {
	it("gives every model with a tenantId column an index, unique constraint or key whose first field is tenantId", () => {
		const unindexed = modelBlocks(schema)
			.filter(({ body }) => /\n\s*tenantId\s+String/.test(body))
			.filter(({ body }) => !/@@(?:index|unique|id)\(\s*\[\s*tenantId\b/.test(body) && !/\n\s*tenantId\s+String\??[^\n]*@unique/.test(body))
			.map(({ name }) => name);
		expect(unindexed, "add @@index([tenantId, …]) so every RLS check can use an index").toStrictEqual([]);
	});
});
