import { describe, expect, it } from "vitest";

import type { TenantDisplayData } from "../../../../tenancy/public-api";
import { TenantAnalyticsReadAdapter } from "../tenant-analytics-read.adapter";

const TENANT = "11111111-1111-4111-8111-111111111111";
const KOPI: TenantDisplayData = { tenantId: TENANT, slug: "kopi", displayName: "Kopi", timeZone: "Asia/Kuala_Lumpur", logo: null };
const NOT_USED = new Error("analytics never lists owners");

describe("TenantAnalyticsReadAdapter", () => {
	it("names a tenant for its analytics (slug, name and zone), or none when it is gone", async () => {
		const adapter = new TenantAnalyticsReadAdapter({
			getDisplayData: (tenantIds: readonly string[]): Promise<ReadonlyMap<string, TenantDisplayData>> =>
				Promise.resolve(new Map(tenantIds.includes(TENANT) ? [[TENANT, KOPI]] : [])),
			listOwnerUserIds: (): Promise<readonly string[]> => Promise.reject(NOT_USED),
		});

		await expect(adapter.findById(TENANT)).resolves.toStrictEqual({ slug: "kopi", displayName: "Kopi", timeZone: "Asia/Kuala_Lumpur" });
		await expect(adapter.findById("22222222-2222-4222-8222-222222222222")).resolves.toBeNull();
	});
});
