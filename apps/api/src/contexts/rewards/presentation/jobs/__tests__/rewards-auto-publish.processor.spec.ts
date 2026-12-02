import { QUEUE_NAMES } from "@workspace/shared";
import { describe, expect, it } from "vitest";
import { ZodError } from "zod";

import { describeRoutes, mountWithRecorder, sent } from "../../../../../../e2e/support/controller-harness";
import { systemActor } from "../../../../../platform/application/actor-context";
import { AutoPublishDueRewardsCommand } from "../../../application/commands/auto-publish-due-rewards/auto-publish-due-rewards.command";
import { RewardsAutoPublishProcessor } from "../rewards-auto-publish.processor";

describeRoutes(RewardsAutoPublishProcessor, "provider", [
	{
		handler: "process",
		args: [{ data: {} }],
		calls: "dispatch",
		with: [
			sent(AutoPublishDueRewardsCommand, { actor: systemActor("queue.rewards.auto_publish", "job", null, "Publish rewards whose review window has elapsed", null) }),
			{ kind: "job", name: QUEUE_NAMES.rewardsAutoPublish },
		],
		answer: { published: 2 },
	},
]);

describe("RewardsAutoPublishProcessor payload", () => {
	it("refuses a job whose payload carries anything, before publishing a reward", async () => {
		const mounted = await mountWithRecorder(RewardsAutoPublishProcessor, "provider");

		await expect(mounted.instance.process({ data: { force: true } })).rejects.toThrow(ZodError);
		expect(mounted.recorder.calls).toEqual([]);
		await mounted.close();
	});
});
