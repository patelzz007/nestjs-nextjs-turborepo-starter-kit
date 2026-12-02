import { describe, expect, it } from "vitest";

import { epochMs } from "../../../../schemas/api/common";

import { MerchantKybDocumentRecordSchema, MerchantKybProfileResponseSchema, type MerchantKybProfileResponse } from "../../../tenancy/schemas/merchant-kyb";
import {
	epochMsToDateInput,
	mapMerchantCreateRewardFormToInput,
	mapRewardResponseToFormValues,
	MAX_REWARD_IMAGES,
	MerchantCreateRewardSchema,
	MerchantRewardFormFieldsSchema,
	parseRewardDateInputToEpochMs,
	RewardResponseSchema,
	type MerchantRewardFormValues,
	type RewardImageResponse,
	type RewardResponse,
} from "../reward";
import { KybDocumentScanStatusSchema } from "../../../tenancy/schemas/tenant-enums";
import { RewardRulesResponseSchema, RewardRulesSchema, type RewardRules } from "../reward-enums";

// Response schemas are OPEN (ADR 022): the API strips unknown keys and clients
// tolerate additive fields. Request schemas sharing the same fields stay CLOSED.

const IMAGE_FILE_ID = "4e5f6a7b-8c9d-4e0f-9a1b-2c3d4e5f6a7b";
const IMAGE_URL = `https://cdn.example.com/stores/org/reward-images/${IMAGE_FILE_ID}/uhd.webp`;
const IMAGE: RewardImageResponse = {
	fileId: IMAGE_FILE_ID,
	url: IMAGE_URL,
	width: 3840,
	height: 2160,
	sources: [
		{ width: 640, url: `https://cdn.example.com/stores/org/reward-images/${IMAGE_FILE_ID}/thumbnail.webp` },
		{ width: 3840, url: IMAGE_URL },
	],
};
const CREATED_AT_MS = 1_786_300_000_000;
const EXPIRY_MS = 1_786_400_000_000;
const MIN_SPEND_MYR = 20;
const MAX_USE_PER_USER = 2;
const REWARD_VALUE = 10;
const QUANTITY_TOTAL = 100;
const DOCUMENT_SIZE_BYTES = 2048;

const REWARD_ID = "7f1c1b9e-8a43-4c2e-9d1a-3b7e6f2a9c01";
const TENANT_ID = "0b6a3c55-2f1d-4e8a-a7b9-5c4d3e2f1a10";
const DOCUMENT_ID = "a3e9d2c1-6b5f-4a7e-8d9c-1f2e3d4c5b6a";

const rules: RewardRules = { minSpendMyr: MIN_SPEND_MYR, maxUsePerUser: MAX_USE_PER_USER };

const reward: RewardResponse = {
	createdAt: epochMs(CREATED_AT_MS),
	updatedAt: epochMs(CREATED_AT_MS),
	isDeleted: false,
	deletedAt: null,
	id: REWARD_ID,
	tenantId: TENANT_ID,
	tenantLogoUrl: null,
	tenantLogoSources: [],
	title: "Free coffee",
	description: "One free coffee",
	rewardType: "FREE_ITEM",
	rewardValue: REWARD_VALUE,
	freeItem: { name: "Flat white", sku: "BEV-FLATWHITE-12OZ" },
	termsConditions: null,
	rewardKind: "CONSUMER",
	category: "food",
	images: [IMAGE],
	quantityTotal: QUANTITY_TOTAL,
	quantityRemaining: QUANTITY_TOTAL,
	quantityReserved: 0,
	startDate: null,
	expiryDate: epochMs(EXPIRY_MS),
	status: "PUBLISHED",
	claimCount: 0,
	redemptionCount: 0,
	referralsEnabled: false,
	referralPoolTotal: null,
	referralPoolRemaining: null,
	referrerRewardId: null,
	rules,
	locationScopeType: "ALL_LOCATIONS",
	locationIds: [],
	audienceType: "EVERYONE",
	minimumTier: "BRONZE",
};

const kybProfile: MerchantKybProfileResponse = {
	tenantId: TENANT_ID,
	businessName: "Kopi Co",
	legalName: null,
	addressText: null,
	contactPhone: null,
	contactEmail: "owner@example.com",
	city: "KUALA_LUMPUR",
	kybStatus: "PENDING",
	kybFields: null,
	documents: [
		{
			id: DOCUMENT_ID,
			fileName: "ssm.pdf",
			mimeType: "application/pdf",
			sizeBytes: DOCUMENT_SIZE_BYTES,
			scanStatus: "CLEAN",
			uploadedAt: epochMs(CREATED_AT_MS),
		},
	],
	status: "ACTIVE",
};

describe("KYB document scan status", () => {
	it("reports a failed scan as SCAN_FAILED, distinct from an infected document", () => {
		expect(KybDocumentScanStatusSchema.options).toEqual(["SCANNING", "CLEAN", "NOT_SCANNED", "INFECTED", "SCAN_FAILED"]);
		expect(MerchantKybDocumentRecordSchema.parse({ ...kybProfile.documents.at(0), scanStatus: "SCAN_FAILED" }).scanStatus).toBe("SCAN_FAILED");
	});
});

describe("reward rules", () => {
	it("rejects unknown keys on the request side", () => {
		expect(RewardRulesSchema.safeParse({ ...rules, internalFlag: true }).success).toBe(false);
	});

	it("strips unknown keys on the response side", () => {
		expect(RewardRulesResponseSchema.parse({ ...rules, internalFlag: true })).toEqual(rules);
	});

	it("keeps the merchant create-reward request closed, including nested rules", () => {
		const request = {
			title: "Free coffee",
			description: "One free coffee",
			rewardType: "FREE_ITEM",
			rewardValue: REWARD_VALUE,
			freeItem: { name: "Coffee", sku: "BEV-COFFEE" },
			category: "food",
			imageFileIds: [IMAGE_FILE_ID],
			quantityTotal: QUANTITY_TOTAL,
			expiryDate: EXPIRY_MS,
		};
		expect(MerchantCreateRewardSchema.safeParse(request).success).toBe(true);
		expect(MerchantCreateRewardSchema.safeParse({ ...request, unexpected: true }).success).toBe(false);
		expect(MerchantCreateRewardSchema.safeParse({ ...request, rules: { ...rules, internalFlag: true } }).success).toBe(false);
		expect(MerchantCreateRewardSchema.safeParse({ ...request, freeItem: { ...request.freeItem, price: 1 } }).success).toBe(false);
	});
});

describe("RewardResponseSchema", () => {
	it("round-trips a reward intact", () => {
		expect(RewardResponseSchema.parse(reward)).toEqual(reward);
	});

	it("strips internal keys at every level instead of rejecting the payload", () => {
		const leaky = { ...reward, internalCost: 1, rules: { ...rules, internalFlag: true } };
		expect(RewardResponseSchema.parse(leaky)).toEqual(reward);
	});

	it("accepts an http(s) merchant logo URL", () => {
		expect(RewardResponseSchema.safeParse({ ...reward, tenantLogoUrl: "https://cdn.example.com/logos/kopi-co.png" }).success).toBe(true);
		expect(RewardResponseSchema.safeParse({ ...reward, tenantLogoUrl: "http://localhost:3001/api/v1/files/local-download?path=logo.png" }).success).toBe(true);
	});

	it("requires the logo key — null means no logo, absence is a contract break", () => {
		const { tenantLogoUrl, ...withoutLogo } = reward;
		expect(RewardResponseSchema.safeParse(withoutLogo).success).toBe(false);
	});

	it("requires at least one image, each with http(s) URLs", () => {
		const { images, ...withoutImages } = reward;
		expect(images).toEqual([IMAGE]);
		expect(RewardResponseSchema.safeParse(withoutImages).success).toBe(false);
		expect(RewardResponseSchema.safeParse({ ...reward, images: [] }).success).toBe(false);
		expect(RewardResponseSchema.safeParse({ ...reward, images: [{ ...IMAGE, url: "javascript:alert(1)" }] }).success).toBe(false);
		expect(RewardResponseSchema.safeParse({ ...reward, images: [{ ...IMAGE, sources: [{ width: 640, url: "/reward-images/a.webp" }] }] }).success).toBe(false);
	});

	it("rejects a non-http(s) or relative logo URL", () => {
		expect(RewardResponseSchema.safeParse({ ...reward, tenantLogoUrl: "javascript:alert(1)" }).success).toBe(false);
		expect(RewardResponseSchema.safeParse({ ...reward, tenantLogoUrl: "data:image/png;base64,AAAA" }).success).toBe(false);
		expect(RewardResponseSchema.safeParse({ ...reward, tenantLogoUrl: "/logos/kopi-co.png" }).success).toBe(false);
	});
});

describe("MerchantKybProfileResponseSchema", () => {
	it("strips unknown keys on the profile and on nested documents", () => {
		const leaky = {
			...kybProfile,
			storageBucket: "private",
			documents: kybProfile.documents.map((document) => ({ ...document, storagePath: "kyb/raw/ssm.pdf" })),
		};
		expect(MerchantKybProfileResponseSchema.parse(leaky)).toEqual(kybProfile);
	});
});

describe("reward images on create", () => {
	const request = {
		title: "Free coffee",
		description: "One free coffee",
		rewardType: "FREE_ITEM",
		rewardValue: REWARD_VALUE,
		freeItem: { name: "Coffee", sku: "BEV-COFFEE" },
		category: "food",
		quantityTotal: QUANTITY_TOTAL,
		expiryDate: EXPIRY_MS,
	};

	function issueMessages(imageFileIds: readonly string[] | undefined): string[] {
		return MerchantCreateRewardSchema.safeParse({ ...request, imageFileIds }).error?.issues.map((issue) => issue.message) ?? [];
	}

	it("needs one to ten distinct images, saying which rule an attempt breaks", () => {
		const ids = Array.from({ length: MAX_REWARD_IMAGES + 1 }, (_, index: number): string => `4e5f6a7b-8c9d-4e0f-9a1b-${String(index).padStart(12, "0")}`);

		expect(MerchantCreateRewardSchema.safeParse({ ...request, imageFileIds: ids.slice(0, MAX_REWARD_IMAGES) }).success).toBe(true);
		expect(MerchantCreateRewardSchema.safeParse(request).error?.issues.map((issue) => issue.path.join("."))).toContain("imageFileIds");
		expect(issueMessages([])).toContain("Add at least one image");
		expect(issueMessages(ids)).toContain("Add up to 10 images");
		expect(issueMessages([IMAGE_FILE_ID, IMAGE_FILE_ID])).toContain("Each image can be added once");
		expect(issueMessages(["not-a-file"])).toContain("Upload the image again");
	});

	it("needs a referral pool when referrals are on, and a store when availability is limited", () => {
		const messages = MerchantCreateRewardSchema.safeParse({
			...request,
			imageFileIds: [IMAGE_FILE_ID],
			referralsEnabled: true,
			locationScopeType: "SELECTED",
		}).error?.issues.map((issue) => issue.message);
		expect(messages).toStrictEqual(["referralPoolTotal is required when referrals are enabled", "Select at least one store when limiting reward availability"]);
	});
});

describe("the merchant reward form", () => {
	const FORM: MerchantRewardFormValues = {
		rewardType: "FREE_ITEM",
		title: "Free coffee",
		description: "One free coffee",
		imageFileIds: [IMAGE_FILE_ID],
		rewardValue: REWARD_VALUE,
		freeItem: { name: "Flat white", sku: "BEV-FLATWHITE-12OZ" },
		startDate: "2026-11-01",
		expiryDate: "2026-11-30",
		quantityTotal: QUANTITY_TOTAL,
		maxClaimsPerUser: MAX_USE_PER_USER,
	};

	it("refuses an expiry before the start", () => {
		expect(MerchantRewardFormFieldsSchema.safeParse(FORM).success).toBe(true);
		expect(MerchantRewardFormFieldsSchema.safeParse({ ...FORM, expiryDate: "2026-10-31" }).error?.issues.map((issue) => issue.message)).toStrictEqual([
			"Expiry date must be on or after the start date",
		]);
	});

	it("sends the minimum spend and the chosen stores only when the form has them", () => {
		const input = mapMerchantCreateRewardFormToInput(
			{ ...FORM, saveAsDraft: false, minPurchase: MIN_SPEND_MYR, locationScopeType: "SELECTED", locationIds: [TENANT_ID] },
			"food",
		);
		expect(input).toMatchObject({ rules: { minSpendMyr: MIN_SPEND_MYR, maxUsePerUser: MAX_USE_PER_USER }, locationScopeType: "SELECTED", locationIds: [TENANT_ID] });
		expect(mapMerchantCreateRewardFormToInput({ ...FORM, saveAsDraft: true }, "food")).toMatchObject({ rules: { maxUsePerUser: MAX_USE_PER_USER }, locationIds: [] });
	});

	it("reads dates as UTC days, and refuses a malformed one", () => {
		expect(parseRewardDateInputToEpochMs("2026-11-01")).toBe(Date.UTC(2026, 10, 1));
		expect(() => parseRewardDateInputToEpochMs("2026-11")).toThrow();
		expect(epochMsToDateInput(epochMs(Date.UTC(2026, 0, 5)), "x")).toBe("2026-01-05");
		expect(epochMsToDateInput(null, "2026-01-01")).toBe("2026-01-01");
	});

	it("loads a reward into the editor, its audience when it is for chosen customers", () => {
		expect(mapRewardResponseToFormValues(reward)).toMatchObject({
			freeItem: { name: "Flat white", sku: "BEV-FLATWHITE-12OZ" },
			minPurchase: MIN_SPEND_MYR,
			maxClaimsPerUser: MAX_USE_PER_USER,
			expiryDate: "2026-08-10",
			audienceCustomerIds: [],
		});
		const forChosen = mapRewardResponseToFormValues(
			{ ...reward, freeItem: null, rules: null, termsConditions: "Dine-in only", audienceType: "SELECTED_CUSTOMERS", startDate: epochMs(CREATED_AT_MS) },
			[TENANT_ID],
		);
		expect(forChosen).toMatchObject({ maxClaimsPerUser: 1, termsConditions: "Dine-in only", audienceCustomerIds: [TENANT_ID], startDate: "2026-08-09" });
		expect(forChosen.freeItem).toBeUndefined();
	});
});
