import "reflect-metadata";
import { Module } from "@nestjs/common";
import { Test, type TestingModule } from "@nestjs/testing";
import { describe, expect, it } from "vitest";

import { HealthProbesModule, HealthService, type ModuleHealthIndicator, type RegisteredModuleHealthIndicator } from "../index";

/** The product's database client, as a provider the database factory injects. */
class FakeDatabase {
	public reachable = true;
}

/** The product's cache indicator, registered as non-critical. */
class FakeCacheIndicator implements ModuleHealthIndicator {
	public readonly isHealthy = (): Promise<boolean> => Promise.resolve(false);
}

/** Provides the product's collaborators, as the product's own modules would. */
@Module({ providers: [FakeDatabase, FakeCacheIndicator], exports: [FakeDatabase, FakeCacheIndicator] })
class ProductModule {}

async function compile(): Promise<TestingModule> {
	return Test.createTestingModule({
		imports: [
			HealthProbesModule.forRoot({
				imports: [ProductModule],
				database: { useFactory: (db: FakeDatabase): ModuleHealthIndicator => ({ isHealthy: (): Promise<boolean> => Promise.resolve(db.reachable) }), inject: [FakeDatabase] },
				indicators: {
					useFactory: (cache: FakeCacheIndicator): readonly RegisteredModuleHealthIndicator[] => [{ name: "cache", indicator: cache, critical: false }],
					inject: [FakeCacheIndicator],
				},
			}),
		],
	}).compile();
}

describe("HealthProbesModule.forRoot", () => {
	it("provides a HealthService over the product's database probe and indicators", async () => {
		const moduleRef = await compile();
		const health = moduleRef.get(HealthService);
		health.markReady();

		await expect(health.readiness()).resolves.toMatchObject({
			status: "ready",
			checks: [
				{ name: "startup", status: "up", critical: true },
				{ name: "database", status: "up", critical: true },
				{ name: "cache", status: "down", critical: false },
			],
		});
	});

	it("reads the injected database client on every probe", async () => {
		const moduleRef = await compile();
		const health = moduleRef.get(HealthService);
		health.markReady();
		moduleRef.get(FakeDatabase).reachable = false;

		await expect(health.healthCheck()).resolves.toMatchObject({ db: "disconnected" });
	});
});
