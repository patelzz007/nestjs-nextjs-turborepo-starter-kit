import "reflect-metadata";
import { OPERATIONAL_ALERTS, type OperationalAlertPort } from "@kit/core";
import { Global, Logger, Module } from "@nestjs/common";
import { Test, type TestingModule } from "@nestjs/testing";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { LogFields, LogFieldsSource } from "../log-options";
import { LogService } from "../log.service";
import { LoggerOperationalAlerts } from "../logger-operational-alerts";
import { LoggingModule } from "../logging.module";
import { MemoryMonitorService } from "../memory/memory-monitor.service";
import { OperationalAlertsLogModule } from "../operational-alerts-log.module";

/** The product's request context, as a global provider the module points at (no dependencies, so no decorator). */
class FakeRequestContext implements LogFieldsSource {
	public logFields(): LogFields | undefined {
		return { correlationId: "corr-module" };
	}
}

/** The product's config, injected into the memory monitor's options factory. */
class FakeConfig {
	public readonly memoryMonitoring: boolean = false;
}

/** Makes the fakes global, as the product's own context and config modules are. */
@Global()
@Module({ providers: [FakeRequestContext, FakeConfig], exports: [FakeRequestContext, FakeConfig] })
class ProductModule {}

afterEach(() => {
	vi.restoreAllMocks();
});

async function compiled(): Promise<TestingModule> {
	return Test.createTestingModule({
		imports: [
			ProductModule,
			LoggingModule.forRoot({
				logFieldsSource: { useFactory: (context: FakeRequestContext): LogFieldsSource => context, inject: [FakeRequestContext] },
				memoryMonitor: {
					useFactory: (config: FakeConfig) => ({ enabled: config.memoryMonitoring, leakDetection: { warmupMs: 1, windowMs: 60_000, growthThresholdMb: 64 } }),
					inject: [FakeConfig],
				},
			}),
			OperationalAlertsLogModule,
		],
	}).compile();
}

describe("LoggingModule.forRoot", () => {
	it("provides a LogService that reads the product's request fields", async () => {
		const log = vi.spyOn(Logger.prototype, "log").mockImplementation((): void => undefined);
		const moduleRef = await compiled();

		moduleRef.get(LogService).info("hello");

		expect(log).toHaveBeenLastCalledWith('hello | {"correlationId":"corr-module"}');
		await moduleRef.close();
	});

	it("builds the memory monitor from the product's options (here off)", async () => {
		const moduleRef = await compiled();
		await moduleRef.init();

		expect(moduleRef.get(MemoryMonitorService).isRunning()).toBe(false);
		await moduleRef.close();
	});
});

describe("OperationalAlertsLogModule", () => {
	it("provides OPERATIONAL_ALERTS as the alert logger", async () => {
		const moduleRef = await compiled();

		expect(moduleRef.get<OperationalAlertPort>(OPERATIONAL_ALERTS)).toBeInstanceOf(LoggerOperationalAlerts);
		await moduleRef.close();
	});
});
