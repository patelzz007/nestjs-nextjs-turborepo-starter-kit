import { describe, expect, it } from "vitest";

import { epochMs } from "../../../../schemas/api/common";
import { getRewardClaimBlockReason, isRewardClaimable, rewardClaimBlockMessage, type RewardClaimBlockReason } from "../claim-availability";

const NOW = epochMs(1_800_000_000_000);
const OPEN = { status: "PUBLISHED", quantityRemaining: 3, expiryDate: epochMs(1_900_000_000_000) } satisfies Parameters<typeof isRewardClaimable>[0];

describe("reward claim availability", () => {
	it("lets a published, unexpired reward with stock be claimed", () => {
		expect(getRewardClaimBlockReason(OPEN, NOW)).toBeNull();
		expect(isRewardClaimable(OPEN, NOW)).toBe(true);
	});

	it.each([
		["not_published", { ...OPEN, status: "DRAFT" }, "This reward is no longer available."],
		["expired", { ...OPEN, expiryDate: epochMs(1_700_000_000_000) }, "This reward has expired."],
		["sold_out", { ...OPEN, quantityRemaining: 0 }, "This reward is sold out. Browse other offers."],
	] satisfies [RewardClaimBlockReason, Parameters<typeof isRewardClaimable>[0], string][])("blocks a %s reward, with the words for it", (reason, reward, message) => {
		expect(getRewardClaimBlockReason(reward, NOW)).toBe(reason);
		expect(isRewardClaimable(reward, NOW)).toBe(false);
		expect(rewardClaimBlockMessage(reason)).toBe(message);
	});
});
