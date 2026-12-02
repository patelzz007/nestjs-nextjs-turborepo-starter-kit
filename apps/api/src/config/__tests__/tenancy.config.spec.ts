import { describe, expect, it } from "vitest";

import { SINGLE_TENANT_SEED_TENANT_ID } from "../../../prisma/seed/tenant-seed-ids";
import { createTestTypedConfig } from "../../../e2e/support/test-api-env";
import { DefaultTenantIdUnavailableError, TenancyConfigService } from "../tenancy.config";

describe("TenancyConfigService", () => {
	it("serves the configured tenant of a single-tenant deployment", () => {
		const tenancy = new TenancyConfigService(createTestTypedConfig({ TENANCY_ENABLED: "false", DEFAULT_TENANT_ID: SINGLE_TENANT_SEED_TENANT_ID }));

		expect(tenancy.mode).toBe("single");
		expect(tenancy.defaultTenantId()).toBe(SINGLE_TENANT_SEED_TENANT_ID);
	});

	it("has no fallback tenant in multi-tenant mode", () => {
		const tenancy = new TenancyConfigService(createTestTypedConfig({ TENANCY_ENABLED: "true", DEFAULT_TENANT_ID: undefined }));

		expect(tenancy.mode).toBe("multi");
		expect(() => tenancy.defaultTenantId()).toThrow(DefaultTenantIdUnavailableError);
	});
});
