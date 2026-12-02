import { Logger } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";

import { describeRoutes, mountWithRecorder, sent } from "../../../../../e2e/support/controller-harness";
import { GetMySignupReferralDashboardQuery } from "../../application/queries/get-my-signup-referral-dashboard/get-my-signup-referral-dashboard.query";
import { SignupReferralController } from "../http/signup-referral.controller";
import { SignupReferralMaintenanceCron } from "../jobs/signup-referral-maintenance.cron";

/** What the parameter decorators hand the routes (the routes pass them on, so their shape is the handlers' concern). */
const ACTOR = { kind: "user", userId: "user-1" };

describeRoutes(SignupReferralController, "controller", [
	{ handler: "dashboard", args: [ACTOR], calls: "execute", with: [sent(GetMySignupReferralDashboardQuery, { actor: ACTOR })] },
	{ handler: "referees", args: [ACTOR, { page: 1 }], calls: "listMyReferees", with: [ACTOR, { page: 1 }] },
]);

describe("SignupReferralMaintenanceCron logging", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it.each([
		[{ firstCodes: 2, successors: 0 }, true],
		[{ firstCodes: 0, successors: 1 }, true],
		[{ firstCodes: 0, successors: 0 }, false],
	])("after issuing %j, logs %s", async (codes: { firstCodes: number; successors: number }, logs: boolean) => {
		const mounted = await mountWithRecorder(SignupReferralMaintenanceCron, "provider");
		const log = vi.spyOn(Logger.prototype, "log").mockImplementation((): void => undefined);
		mounted.recorder.answer("dispatch", codes);

		await mounted.instance.maintain();

		expect(log.mock.calls).toEqual(logs ? [[{ event: "signup_referral.maintained", ...codes }]] : []);
		await mounted.close();
	});
});
