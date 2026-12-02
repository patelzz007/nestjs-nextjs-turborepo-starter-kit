import { describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../../e2e/support/recording-prisma";
import { createTestTypedConfig } from "../../../../../e2e/support/test-api-env";
import { LoadTestTrafficKeys, type LoadTestKeyClient } from "../../throttling/load-test-traffic-keys";
import { PrismaTenantRouteLookup } from "../prisma-tenant-route.lookup";

const TENANT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SELECT = { id: true, slug: true, lifecycleState: true };
const ONE_MINUTE_MS = 60_000;

describe("PrismaTenantRouteLookup", () => {
	it("reads a live tenant by id, and answers null for none", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer("tenant.findFirst", { id: TENANT_ID, slug: "acme", lifecycleState: "ACTIVE" }, null);
		const lookup = new PrismaTenantRouteLookup(prisma.transactions());

		await expect(lookup.findLiveById(TENANT_ID)).resolves.toStrictEqual({ id: TENANT_ID, slug: "acme", lifecycleState: "ACTIVE" });
		await expect(lookup.findLiveById(TENANT_ID)).resolves.toBeNull();
		expect(prisma.argsOf("tenant.findFirst")).toStrictEqual([
			{ where: { id: TENANT_ID, isDeleted: false }, select: SELECT },
			{ where: { id: TENANT_ID, isDeleted: false }, select: SELECT },
		]);
	});

	it("resolves a route key by id when it is a uuid, and always by current or past slug", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer("tenant.findFirst", { id: TENANT_ID, slug: "acme", lifecycleState: "RESTRICTED" }, null);
		const lookup = new PrismaTenantRouteLookup(prisma.transactions());

		await expect(lookup.findLiveByRouteKey(TENANT_ID)).resolves.toStrictEqual({ id: TENANT_ID, slug: "acme", lifecycleState: "RESTRICTED" });
		await expect(lookup.findLiveByRouteKey("old-acme")).resolves.toBeNull();

		expect(prisma.argsOf("tenant.findFirst")).toStrictEqual([
			{ where: { isDeleted: false, OR: [{ id: TENANT_ID }, { slug: TENANT_ID }, { slugHistory: { some: { slug: TENANT_ID } } }] }, select: SELECT },
			{ where: { isDeleted: false, OR: [{ slug: "old-acme" }, { slugHistory: { some: { slug: "old-acme" } } }] }, select: SELECT },
		]);
	});
});

describe("LoadTestTrafficKeys on Redis", () => {
	it("stores a key with its run's length, asks Redis whether it is live, and reuses a positive answer for a second", async () => {
		const config = createTestTypedConfig();
		const stored: string[] = [];
		let existsCalls = 0;
		const redis: LoadTestKeyClient = {
			set: (key: string, value: string, mode: "PX", milliseconds: number): Promise<string | null> => {
				stored.push(`${key}=${value} ${mode} ${String(milliseconds)}`);
				return Promise.resolve("OK");
			},
			exists: (key: string): Promise<number> => {
				existsCalls += 1;
				return Promise.resolve(key.endsWith(":run-key") ? 1 : 0);
			},
		};
		const keys = new LoadTestTrafficKeys(config, redis);

		await keys.issue("run-key", ONE_MINUTE_MS);
		const answers = [await keys.isLive("run-key"), await keys.isLive("run-key"), await keys.isLive("other-key")];

		expect(stored).toStrictEqual([`${config.redisNamespace.key("load-test:traffic:run-key")}=1 PX ${String(ONE_MINUTE_MS)}`]);
		expect(answers).toStrictEqual([true, true, false]);
		expect(existsCalls).toBe(2);
	});
});
