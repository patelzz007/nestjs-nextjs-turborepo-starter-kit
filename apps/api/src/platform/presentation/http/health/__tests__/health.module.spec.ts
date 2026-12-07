import { afterEach, describe, expect, it, vi } from "vitest";

import { createTestTypedConfig } from "../../../../../../e2e/support/test-api-env";
import { PrismaService } from "../../../../../prisma/prisma.service";
import { prismaDatabaseProbe } from "../health.module";

describe("prismaDatabaseProbe", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("is healthy when `SELECT 1` answers", async () => {
		const prisma = new PrismaService(createTestTypedConfig());
		const query = vi.spyOn(prisma, "$queryRaw").mockResolvedValue([{ "?column?": 1 }]);

		await expect(prismaDatabaseProbe(prisma).isHealthy()).resolves.toBe(true);
		expect(query).toHaveBeenCalledTimes(1);
	});

	it("rejects when the query fails (the kit's probe timeout turns that into down)", async () => {
		const prisma = new PrismaService(createTestTypedConfig());
		vi.spyOn(prisma, "$queryRaw").mockRejectedValue(new Error("ECONNREFUSED"));

		await expect(prismaDatabaseProbe(prisma).isHealthy()).rejects.toThrow("ECONNREFUSED");
	});
});
