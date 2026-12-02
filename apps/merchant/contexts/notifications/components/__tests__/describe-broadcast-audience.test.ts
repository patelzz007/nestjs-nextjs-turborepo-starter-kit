import { describe, expect, it } from "vitest";

import { describeBroadcastAudience } from "@/contexts/notifications/components/merchant-broadcast-detail-page-view";
import { broadcastFixture } from "@/testing/broadcasts";

const CUSTOMER = "0193f2c4-0000-7000-8000-000000000001";

describe("describeBroadcastAudience", () => {
	it("counts one picked customer in the singular", () => {
		const broadcast = broadcastFixture({ audience: { kind: "tenant-customers", claimedWithinDays: 60, redeemed: "any", locationId: null, customerIds: [CUSTOMER] } });

		expect(describeBroadcastAudience(broadcast)).toBe("1 customer you picked");
	});

	it("names customers who have not redeemed yet", () => {
		const broadcast = broadcastFixture({ audience: { kind: "tenant-customers", claimedWithinDays: 30, redeemed: "not-redeemed", locationId: null, customerIds: null } });

		expect(describeBroadcastAudience(broadcast)).toBe("Customers who claimed in the last 30 days, who have not redeemed yet");
	});
});
