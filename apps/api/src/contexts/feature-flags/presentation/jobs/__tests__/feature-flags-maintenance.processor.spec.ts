import { describe, expect, it } from "vitest";
import { ZodError } from "zod";

import { describeRoutes, mountWithRecorder } from "../../../../../../e2e/support/controller-harness";
import { FeatureFlagsMaintenanceProcessor } from "../feature-flags-maintenance.processor";

describeRoutes(FeatureFlagsMaintenanceProcessor, "provider", [{ handler: "process", args: [{ data: {} }], calls: "run", with: [], answer: { expired: 2, version: 9 } }]);

describe("FeatureFlagsMaintenanceProcessor payload", () => {
	it("refuses a job whose payload carries anything, before any maintenance runs", async () => {
		const mounted = await mountWithRecorder(FeatureFlagsMaintenanceProcessor, "provider");

		expect(() => mounted.instance.process({ data: { force: true } })).toThrow(ZodError);
		expect(mounted.recorder.calls).toEqual([]);
		await mounted.close();
	});
});
