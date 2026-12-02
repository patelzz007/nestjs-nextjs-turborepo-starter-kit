// The rewards copy switches end in `assertNever`: the types make the default arm unreachable, so only a value from
// outside the types (an API newer than this build) reaches it. `z.custom` builds one without a cast, and each switch
// must refuse it loudly instead of showing nothing.
import type { RewardStatus, RewardType } from "@workspace/shared";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { getRewardValueField } from "@/contexts/rewards/components/merchant-reward-form.constants";
import { describeRewardStatusNote } from "@/contexts/rewards/lib/reward-detail";

describe("rewards exhaustiveness guards", () => {
	it("refuses a reward type it has no value field for", () => {
		expect(() => getRewardValueField(z.custom<RewardType>(() => true).parse("SPIN_THE_WHEEL"))).toThrow("reward type");
	});

	it("refuses a reward status it has no note for", () => {
		expect(() => describeRewardStatusNote(z.custom<RewardStatus>(() => true).parse("ARCHIVED"))).toThrow("reward status");
	});
});
