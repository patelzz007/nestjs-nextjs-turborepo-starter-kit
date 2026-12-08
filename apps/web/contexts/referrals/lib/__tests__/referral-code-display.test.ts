import { describe, expect, it } from "vitest";

import { groupReferralCode } from "@/contexts/referrals/lib/referral-code-display";

describe("groupReferralCode", () => {
	it("splits an eight-character code into two groups of four", () => {
		expect(groupReferralCode("QEGYE7RH")).toEqual({ head: "QEGY", tail: "E7RH" });
	});

	it("gives the first group the extra character of an odd-length code", () => {
		expect(groupReferralCode("ABCDE")).toEqual({ head: "ABC", tail: "DE" });
	});

	it("never adds or drops a character: the groups join back to the code", () => {
		const { head, tail } = groupReferralCode("AB23CD45");
		expect(`${head}${tail}`).toBe("AB23CD45");
	});

	it("leaves an empty code empty", () => {
		expect(groupReferralCode("")).toEqual({ head: "", tail: "" });
	});
});
