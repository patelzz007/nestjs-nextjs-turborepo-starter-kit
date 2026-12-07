import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MaintenanceSchedulerModule, MaintenanceSchedulerRegistry } from "../index";
import { fakeMaintenanceQueue } from "./fake-maintenance-queue";

const JOB_OPTIONS = { attempts: 2, removeOnComplete: 10, removeOnFail: 20 };
const EVERY_MS = 1_000;

describe("MaintenanceSchedulerModule.forRoot", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("provides one global registry that registers with the product's job preset", async () => {
		vi.spyOn(Logger.prototype, "log").mockImplementation((): void => undefined);
		const moduleRef = await Test.createTestingModule({ imports: [MaintenanceSchedulerModule.forRoot({ jobOptions: JOB_OPTIONS })] }).compile();
		const registry = moduleRef.get(MaintenanceSchedulerRegistry);
		const queue = fakeMaintenanceQueue();
		registry.add(queue, { queueName: "q", schedulerId: "s", everyMs: EVERY_MS, jobName: "tick", data: {} });

		await registry.registerAll();

		expect(queue.upsertJobScheduler).toHaveBeenCalledWith("s", { every: EVERY_MS }, { name: "tick", data: {}, opts: JOB_OPTIONS });
		await moduleRef.close();
	});
});
