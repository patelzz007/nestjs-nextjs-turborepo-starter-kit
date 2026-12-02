// @vitest-environment jsdom
// The editor's form instance: one typed setter per field, each landing in the values the sections read.
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { rewardEditorErrors, useRewardEditorForm, type RewardEditorInput } from "@/contexts/rewards/lib/reward-editor-form";

const IMAGE_ID = "4e5f6a7b-8c9d-4e0f-9a1b-2c3d4e5f6a7b";
const LOCATION_ID = "0199a1b2-0000-7000-8000-0000000000b1";
const CUSTOMER_ID = "0199a1b2-0000-7000-8000-0000000000c1";

const STARTING: RewardEditorInput = {
	rewardType: "DISCOUNT",
	title: "20% off nasi lemak",
	description: "Any nasi lemak set.",
	imageFileIds: [IMAGE_ID],
	rewardValue: "20",
	freeItemName: "",
	freeItemSku: "",
	minPurchase: "",
	termsConditions: "",
	startDate: "2026-11-01",
	expiryDate: "2026-11-30",
	quantityTotal: "100",
	maxClaimsPerUser: 1,
	locationScopeType: "ALL_LOCATIONS",
	locationIds: [],
	audienceType: "EVERYONE",
	audienceCustomerIds: [],
	minimumTier: "BRONZE",
};

/** A different value for every field. */
const EDITED: RewardEditorInput = {
	rewardType: "FREE_ITEM",
	title: "Free teh tarik",
	description: "One cup with any meal.",
	imageFileIds: [],
	rewardValue: "1",
	freeItemName: "Teh tarik",
	freeItemSku: "TT-01",
	minPurchase: "15",
	termsConditions: "Dine-in only.",
	startDate: "2026-12-01",
	expiryDate: "2026-12-31",
	quantityTotal: "50",
	maxClaimsPerUser: 2,
	locationScopeType: "SELECTED",
	locationIds: [LOCATION_ID],
	audienceType: "SELECTED_CUSTOMERS",
	audienceCustomerIds: [CUSTOMER_ID],
	minimumTier: "GOLD",
};

describe("useRewardEditorForm", () => {
	it("sets every field through its own setter", () => {
		const { result } = renderHook(() => useRewardEditorForm({ defaultValues: STARTING, defaultMeta: "save", onValid: vi.fn() }));

		act(() => {
			for (const field of Object.keys(EDITED).filter((key): key is keyof RewardEditorInput => key in STARTING)) {
				result.current.editor.setField(field, EDITED[field]);
			}
		});

		expect(result.current.editor.values).toEqual(EDITED);
	});
});

describe("rewardEditorErrors: the free item", () => {
	it("puts an issue with the free item's name on its name box", () => {
		const errors = rewardEditorErrors({ ...STARTING, rewardType: "FREE_ITEM", rewardValue: "1", freeItemName: "", freeItemSku: "" });

		expect(errors.freeItemName).toBeDefined();
	});
});
