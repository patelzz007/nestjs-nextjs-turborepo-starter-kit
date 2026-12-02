import { describe, expect, it } from "vitest";

import { AdminLocationReviewSchema, ReviewTenantAccessRequestSchema, TenantMemberInviteSchema } from "../tenant";

const LOCATION = "019b76da-a800-7000-8000-0000000000c1";
const OTHER_LOCATION = "019b76da-a800-7000-8000-0000000000c2";

function messagesOf(result: { readonly error?: { readonly issues: readonly { readonly message: string }[] } | undefined }): string[] {
	return result.error?.issues.map((issue) => issue.message) ?? [];
}

describe("AdminLocationReviewSchema", () => {
	it("approves without a reason, and declines only with one", () => {
		expect(AdminLocationReviewSchema.safeParse({ approve: true }).success).toBe(true);
		expect(AdminLocationReviewSchema.safeParse({ approve: false, rejectionReason: "Address not found" }).success).toBe(true);
		expect(messagesOf(AdminLocationReviewSchema.safeParse({ approve: false }))).toStrictEqual(["Rejection reason is required when declining a store request"]);
		expect(messagesOf(AdminLocationReviewSchema.safeParse({ approve: false, rejectionReason: "   " }))).toStrictEqual([
			"Rejection reason is required when declining a store request",
		]);
	});
});

describe("ReviewTenantAccessRequestSchema", () => {
	it("declines with nothing more, and approves with a role and a scope that fits", () => {
		expect(ReviewTenantAccessRequestSchema.safeParse({ approve: false }).success).toBe(true);
		expect(ReviewTenantAccessRequestSchema.safeParse({ approve: true, role: "MANAGER", locationScopeType: "ALL_LOCATIONS", locationIds: [] }).success).toBe(true);
		expect(ReviewTenantAccessRequestSchema.safeParse({ approve: true, role: "CASHIER", locationScopeType: "SELECTED", locationIds: [LOCATION] }).success).toBe(true);
	});

	it.each([
		["a selected scope without stores", { locationScopeType: "SELECTED", locationIds: [] }, ["Select at least one location"]],
		["stores on an all-stores scope", { locationScopeType: "ALL_LOCATIONS", locationIds: [LOCATION] }, ["Locations can only be listed for a selected-locations scope"]],
		["the same store twice", { locationScopeType: "SELECTED", locationIds: [LOCATION, LOCATION] }, ["Each location may be listed only once"]],
	])("refuses %s", (_case: string, scope: object, messages: string[]) => {
		expect(messagesOf(ReviewTenantAccessRequestSchema.safeParse({ approve: true, role: "MANAGER", ...scope }))).toStrictEqual(messages);
	});
});

describe("TenantMemberInviteSchema", () => {
	it("invites a manager or cashier to every store or the selected ones", () => {
		expect(TenantMemberInviteSchema.safeParse({ email: "kai@example.test", role: "CASHIER" }).success).toBe(true);
		expect(
			TenantMemberInviteSchema.safeParse({ email: "kai@example.test", role: "MANAGER", locationScopeType: "SELECTED", locationIds: [LOCATION, OTHER_LOCATION] }).success,
		).toBe(true);
	});

	it("never makes an owner by invite, and needs a store for a selected scope", () => {
		expect(messagesOf(TenantMemberInviteSchema.safeParse({ email: "kai@example.test", role: "OWNER", locationScopeType: "SELECTED", locationIds: [] }))).toStrictEqual([
			"Owner role cannot be assigned via team invite",
			"Select at least one location",
		]);
	});
});
