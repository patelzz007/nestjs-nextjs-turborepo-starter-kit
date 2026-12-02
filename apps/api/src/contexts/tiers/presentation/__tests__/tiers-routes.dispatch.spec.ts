import { Logger } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";

import { describeRoutes, mountWithRecorder, sent } from "../../../../../e2e/support/controller-harness";
import { systemActor } from "../../../../platform/application/actor-context";
import { ReviewCustomerTiersCommand } from "../../application/commands/review-customer-tiers/review-customer-tiers.command";
import { TIER_STANDING_EVALUATE_OPERATION } from "../../application/ports/tiers.tokens";
import { AdminTiersController, AdminUserTierController } from "../http/admin-tiers.controller";
import { TiersController } from "../http/tiers.controller";
import { TierReviewCron } from "../jobs/tier-review.cron";

/** What the parameter decorators hand the routes (the routes pass them on, so their shape is the services' concern). */
const ACTOR = { kind: "user", userId: "user-1" };

describeRoutes(AdminTiersController, "controller", [
	{ handler: "read", args: [ACTOR], calls: "settings", with: [ACTOR] },
	{ handler: "update", args: [ACTOR, { windowDays: 90 }], calls: "update", with: [ACTOR, { windowDays: 90 }] },
	{ handler: "distribution", args: [ACTOR], calls: "distribution", with: [ACTOR] },
]);

describeRoutes(AdminUserTierController, "controller", [{ handler: "tier", args: [ACTOR, { userId: "user-2" }], calls: "userTier", with: [ACTOR, "user-2"] }]);

describeRoutes(TiersController, "controller", [
	{ handler: "availability", args: [ACTOR], calls: "availability", with: [ACTOR] },
	{ handler: "me", args: [ACTOR], calls: "myTier", with: [ACTOR] },
]);

const REVIEW = sent(ReviewCustomerTiersCommand, { actor: systemActor(TIER_STANDING_EVALUATE_OPERATION, "cron", null, "Nightly customer tier review", null) });

describe("TierReviewCron", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it.each([
		[5, [[{ event: "tiers.reviewed", reviewed: 5 }]]],
		[0, []],
	])("dispatches the nightly review and, after reviewing %i customers, logs %j", async (reviewed: number, logged: object[]) => {
		const mounted = await mountWithRecorder(TierReviewCron, "provider");
		const log = vi.spyOn(Logger.prototype, "log").mockImplementation((): void => undefined);
		mounted.recorder.answer("dispatch", { reviewed });

		await mounted.instance.review();

		expect(mounted.recorder.calls).toEqual([{ method: "dispatch", args: [REVIEW, { kind: "cron", name: "TierReviewCron.review" }] }]);
		expect(log.mock.calls).toEqual(logged);
		await mounted.close();
	});
});
