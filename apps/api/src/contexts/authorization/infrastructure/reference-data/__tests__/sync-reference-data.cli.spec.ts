import { Logger } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ReferenceDataSyncReport } from "../../../application/ports/catalog-sync.port";
import { SYNC_REFERENCE_DATA_EXIT_CODES } from "../sync-reference-data.report";

/** The composition and the client the entry script builds: their real behaviour has its own specs (they need a database). */
const mocks = vi.hoisted(() => ({
	sync: vi.fn<() => Promise<ReferenceDataSyncReport>>(),
	disconnect: vi.fn<() => Promise<void>>(),
}));

vi.mock("../reference-data.composition", () => ({
	createReferenceDataSyncService: (): { readonly sync: typeof mocks.sync } => ({ sync: mocks.sync }),
	systemOperationRunner: (): null => null,
}));
vi.mock("../../../../../prisma/prisma.service", () => ({
	PrismaService: class {
		public $disconnect(): Promise<void> {
			return mocks.disconnect();
		}
	},
}));
vi.mock("../../../../../config/api-config", async () => ({ getApiConfig: (await import("../../../../../../e2e/support/test-api-env")).createTestApiConfig }));

/** Runs the entry script once, as `tsx` would (it does its work on import), and answers the exit code it set. */
async function runEntryScript(): Promise<number | string | null | undefined> {
	vi.resetModules();
	await import("../sync-reference-data.cli");
	return process.exitCode;
}

describe("sync-reference-data entry script", () => {
	let exitCodeBefore: typeof process.exitCode;

	beforeEach(() => {
		exitCodeBefore = process.exitCode;
		mocks.sync.mockReset();
		mocks.disconnect.mockReset().mockResolvedValue(undefined);
	});

	afterEach(() => {
		process.exitCode = exitCodeBefore;
		vi.restoreAllMocks();
	});

	it("prints the sync's report, exits 0 and disconnects", async () => {
		const log = vi.spyOn(Logger.prototype, "log").mockImplementation((): void => undefined);
		mocks.sync.mockResolvedValue({ sections: [], totalChanges: 0 });

		await expect(runEntryScript()).resolves.toBe(SYNC_REFERENCE_DATA_EXIT_CODES.success);
		expect(log).toHaveBeenCalledWith("Reference data sync\nReference data already matches the catalog: nothing was written.");
		expect(mocks.disconnect).toHaveBeenCalledOnce();
	});

	it("reports a failure and exits 70, still disconnecting", async () => {
		const error = vi.spyOn(Logger.prototype, "error").mockImplementation((): void => undefined);
		mocks.sync.mockRejectedValue(new Error("connect ECONNREFUSED"));

		await expect(runEntryScript()).resolves.toBe(SYNC_REFERENCE_DATA_EXIT_CODES.failed);
		expect(error).toHaveBeenCalledWith("The reference data sync failed (sections already committed stay; re-run to continue): connect ECONNREFUSED");
		expect(mocks.disconnect).toHaveBeenCalledOnce();
	});
});
