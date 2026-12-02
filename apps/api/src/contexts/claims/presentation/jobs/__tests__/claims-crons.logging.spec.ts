import { Logger } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";

import { mountWithRecorder } from "../../../../../../e2e/support/controller-harness";
import { LegacyRewardNoticesCron } from "../legacy-reward-notices.cron";
import { SignupSuccessNoticesCron } from "../signup-success-notices.cron";

afterEach(() => {
	vi.restoreAllMocks();
});

describe("LegacyRewardNoticesCron logging", () => {
	it.each([
		[3, [[{ event: "notifications.legacy_inbox_moved", moved: 3 }]]],
		[0, []],
	])("after moving %i notices, logs %j", async (moved: number, logged: object[]) => {
		const mounted = await mountWithRecorder(LegacyRewardNoticesCron, "provider");
		const log = vi.spyOn(Logger.prototype, "log").mockImplementation((): void => undefined);
		mounted.recorder.answer("dispatch", { moved });

		await mounted.instance.migrate();

		expect(log.mock.calls).toEqual(logged);
		await mounted.close();
	});
});

describe("SignupSuccessNoticesCron logging", () => {
	it.each([
		[2, [[{ event: "signup_referral.notifications_swept", delivered: 2 }]]],
		[0, []],
	])("after delivering %i notices, logs %j", async (delivered: number, logged: object[]) => {
		const mounted = await mountWithRecorder(SignupSuccessNoticesCron, "provider");
		const log = vi.spyOn(Logger.prototype, "log").mockImplementation((): void => undefined);
		mounted.recorder.answer("dispatch", { delivered });

		await mounted.instance.sweep();

		expect(log.mock.calls).toEqual(logged);
		await mounted.close();
	});
});
