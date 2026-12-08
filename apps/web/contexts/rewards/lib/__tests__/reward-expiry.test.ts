import { describe, expect, it } from "vitest";

import { daysLeft, ENDING_SOON_DAYS, isEndingSoon } from "@/contexts/rewards/lib/reward-expiry";

const NOW_MS = Date.UTC(2026, 11, 8, 12);
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

describe("daysLeft", () => {
	it("rounds a part day up, so anything ending within 24 hours has one day left", () => {
		expect(daysLeft(NOW_MS + HOUR_MS, NOW_MS)).toBe(1);
		expect(daysLeft(NOW_MS + DAY_MS, NOW_MS)).toBe(1);
		expect(daysLeft(NOW_MS + DAY_MS + 1, NOW_MS)).toBe(2);
	});

	it("is zero or less once the offer is over", () => {
		expect(daysLeft(NOW_MS, NOW_MS)).toBe(0);
		expect(daysLeft(NOW_MS - DAY_MS, NOW_MS)).toBe(-1);
	});
});

describe("isEndingSoon", () => {
	it("flags an offer ending within the window, up to and including its last day", () => {
		expect(isEndingSoon(NOW_MS + HOUR_MS, NOW_MS)).toBe(true);
		expect(isEndingSoon(NOW_MS + ENDING_SOON_DAYS * DAY_MS, NOW_MS)).toBe(true);
	});

	it("does not flag an offer with more time left", () => {
		expect(isEndingSoon(NOW_MS + ENDING_SOON_DAYS * DAY_MS + 1, NOW_MS)).toBe(false);
	});

	it("does not flag an offer that is already over", () => {
		expect(isEndingSoon(NOW_MS, NOW_MS)).toBe(false);
		expect(isEndingSoon(NOW_MS - HOUR_MS, NOW_MS)).toBe(false);
	});
});
