import type { TenantRateLimitOverride } from "@prisma/client";
import { epochMs, RATE_LIMIT_WEEK_MS } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { FixedClock } from "../../../../application/__tests__/fixed-clock";
import { NotFoundError } from "../../../../application/errors/app-error";
import { LIVE_ROW_FIELDS } from "../../../persistence/__tests__/base-row-fields";
import { PrismaTenantRateLimitOverrides } from "../prisma-tenant-rate-limit-overrides";

const NOW = 1_790_000_000_000;
const LATER = NOW + 86_400_000;
const TENANT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER_TENANT = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ADMIN = "11111111-1111-4111-8111-111111111111";

function overrideRow(id: string, tenantId: string, overrides: Partial<TenantRateLimitOverride> = {}): TenantRateLimitOverride {
	return {
		...LIVE_ROW_FIELDS,
		id,
		tenantId,
		policyName: "TENANT_TRAFFIC",
		limit: 200,
		windowMs: BigInt(4_000),
		reason: "Launch week traffic for the spring sale",
		expiresAt: BigInt(LATER),
		setByUserId: ADMIN,
		createdAt: BigInt(NOW),
		updatedAt: BigInt(NOW),
		...overrides,
	};
}

let prisma: RecordingPrisma;
let overrides: PrismaTenantRateLimitOverrides;

beforeEach(() => {
	prisma = new RecordingPrisma();
	overrides = new PrismaTenantRateLimitOverrides(prisma.transactions(), new FixedClock(epochMs(NOW)));
});

describe("PrismaTenantRateLimitOverrides", () => {
	it("reads a tenant's live overrides by policy", async () => {
		prisma.answer("tenantRateLimitOverride.findMany", [
			overrideRow("o-1", TENANT),
			overrideRow("o-2", TENANT, { policyName: "TENANT_BROADCASTS", limit: 5, windowMs: BigInt(RATE_LIMIT_WEEK_MS) }),
		]);

		const live = await overrides.liveForTenant(TENANT);

		expect([...live.entries()]).toStrictEqual([
			["TENANT_TRAFFIC", { limit: 200, windowMs: 4_000, expiresAt: LATER }],
			["TENANT_BROADCASTS", { limit: 5, windowMs: RATE_LIMIT_WEEK_MS, expiresAt: LATER }],
		]);
		expect(prisma.argsOf("tenantRateLimitOverride.findMany")).toStrictEqual([{ where: { tenantId: TENANT, isDeleted: false, expiresAt: { gt: BigInt(NOW) } } }]);
	});

	it("lists every live override with its tenant's name, naming a tenant that is gone as unknown", async () => {
		prisma.answer("tenantRateLimitOverride.findMany", [overrideRow("o-1", TENANT), overrideRow("o-2", OTHER_TENANT, { deletedAt: BigInt(NOW) })]);
		prisma.answer("tenant.findMany", [{ id: TENANT, displayName: "Acme Coffee" }]);

		const listed = await overrides.list(ADMIN);

		expect(listed.map((each) => [each.id, each.tenantName, each.deletedAt])).toStrictEqual([
			["o-1", "Acme Coffee", null],
			["o-2", "Unknown tenant", NOW],
		]);
		expect(prisma.argsOf("tenant.findMany")).toStrictEqual([{ where: { id: { in: [TENANT, OTHER_TENANT] } }, select: { id: true, displayName: true } }]);
	});

	it("replaces a tenant's override for one policy, ending the previous one now", async () => {
		prisma.answer("tenant.findFirst", { id: TENANT, displayName: "Acme Coffee" });
		prisma.answer("tenantRateLimitOverride.create", overrideRow("o-3", TENANT, { limit: 5, windowMs: BigInt(RATE_LIMIT_WEEK_MS), policyName: "TENANT_BROADCASTS" }));

		const set = await overrides.set(
			{ tenantId: TENANT, policyName: "TENANT_BROADCASTS", perWeek: 5, reason: "Holiday campaign broadcasts", expiresAt: epochMs(LATER) },
			ADMIN,
		);

		expect(set).toMatchObject({ id: "o-3", tenantName: "Acme Coffee", policyName: "TENANT_BROADCASTS", limit: 5 });
		expect(prisma.argsOf("tenantRateLimitOverride.updateMany")).toStrictEqual([
			{
				where: { tenantId: TENANT, policyName: "TENANT_BROADCASTS", isDeleted: false },
				data: { isDeleted: true, deletedAt: BigInt(NOW), deletedBy: ADMIN, updatedAt: BigInt(NOW), updatedBy: ADMIN },
			},
		]);
		expect(prisma.argsOf("tenantRateLimitOverride.create")).toStrictEqual([
			{
				data: {
					tenantId: TENANT,
					policyName: "TENANT_BROADCASTS",
					limit: 5,
					windowMs: BigInt(RATE_LIMIT_WEEK_MS),
					reason: "Holiday campaign broadcasts",
					expiresAt: BigInt(LATER),
					setByUserId: ADMIN,
					createdBy: ADMIN,
					updatedBy: ADMIN,
				},
			},
		]);
	});

	it("refuses an override for a tenant that does not exist", async () => {
		await expect(
			overrides.set({ tenantId: TENANT, policyName: "TENANT_TRAFFIC", ratePerSecond: 50, burst: 200, reason: "Launch week traffic", expiresAt: epochMs(LATER) }, ADMIN),
		).rejects.toThrow(NotFoundError);
		expect(prisma.callsTo("tenantRateLimitOverride.create")).toHaveLength(0);
	});

	it("ends a live override and names its tenant, or answers null when there is none", async () => {
		prisma.answer("tenantRateLimitOverride.findFirst", { tenantId: TENANT }, null);

		await expect(overrides.remove("o-1", ADMIN)).resolves.toBe(TENANT);
		await expect(overrides.remove("o-1", ADMIN)).resolves.toBeNull();

		expect(prisma.argsOf("tenantRateLimitOverride.updateMany")).toStrictEqual([
			{ where: { id: "o-1", isDeleted: false }, data: { isDeleted: true, deletedAt: BigInt(NOW), deletedBy: ADMIN, updatedAt: BigInt(NOW), updatedBy: ADMIN } },
		]);
	});
});
