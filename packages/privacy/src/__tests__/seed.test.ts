import { describe, expect, it } from "vitest";

import { accountErasureSeedRows } from "../seed";

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;

describe("accountErasureSeedRows", () => {
	it("builds one request in each state, every column filled for its state", () => {
		const rows = accountErasureSeedRows({
			now: NOW,
			completed: { id: "e-done", userId: "tombstone", requestedByUserId: "support", reason: "Asked by email" },
			cancelled: { id: "e-cancelled", userId: "bob" },
			pending: { id: "e-pending", userId: "carol" },
		});

		expect(rows).toStrictEqual([
			{
				id: "e-done",
				userId: "tombstone",
				status: "COMPLETED",
				requestedByUserId: "support",
				reason: "Asked by email",
				requestedAt: BigInt(NOW - 33 * DAY),
				scheduledFor: BigInt(NOW - 3 * DAY),
				cancelledAt: null,
				cancelledByUserId: null,
				completedAt: BigInt(NOW - 3 * DAY),
			},
			{
				id: "e-cancelled",
				userId: "bob",
				status: "CANCELLED",
				requestedByUserId: "bob",
				reason: null,
				requestedAt: BigInt(NOW - 10 * DAY),
				scheduledFor: BigInt(NOW + 20 * DAY),
				cancelledAt: BigInt(NOW - 8 * DAY),
				cancelledByUserId: "bob",
				completedAt: null,
			},
			{
				id: "e-pending",
				userId: "carol",
				status: "PENDING",
				requestedByUserId: "carol",
				reason: null,
				requestedAt: BigInt(NOW - 2 * DAY),
				scheduledFor: BigInt(NOW + 28 * DAY),
				cancelledAt: null,
				cancelledByUserId: null,
				completedAt: null,
			},
		]);
	});
});
