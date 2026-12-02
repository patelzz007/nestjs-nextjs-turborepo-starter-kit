import { describe, expect, it } from "vitest";

import {
	CreateFileUploadUrlSchema,
	describeImageDimensionProblem,
	getFileCategoryPolicy,
	parseFileUploadRequest,
	toFileUploadPolicy,
	type FileUploadRequest,
	type ImageRules,
} from "../storage";

const USER_ID = "019b76da-a800-7000-8000-0000000000a1";
const TENANT_ID = "019b76da-a800-7000-8000-0000000000c1";
const FILE: Omit<FileUploadRequest, "category"> = { fileName: "doc.pdf", mimeType: "application/pdf", sizeBytes: 8, checksumSha256: "a".repeat(64) };

describe("upload policies", () => {
	it("takes up to five KYB documents at once, and one file of any other category", () => {
		expect(toFileUploadPolicy(getFileCategoryPolicy("MERCHANT_KYB")).maxCount).toBe(5);
		expect(toFileUploadPolicy(getFileCategoryPolicy("USER_AVATAR")).maxCount).toBe(1);
	});

	it("names a portrait and a square shape in the uploader's words", () => {
		const portrait: ImageRules = { aspectWidth: 4, aspectHeight: 5, minWidth: 800, minHeight: 1000, variants: [{ kind: "THUMBNAIL", width: 400 }] };
		expect(describeImageDimensionProblem("aspect_ratio", portrait)).toBe("Images must be 4:5 (portrait).");
		expect(describeImageDimensionProblem("aspect_ratio", { ...portrait, aspectWidth: 1, aspectHeight: 1 })).toBe("Images must be 1:1 (square).");
	});
});

describe("CreateFileUploadUrlSchema", () => {
	it("needs the product of a product image and the person of their own upload", () => {
		expect(CreateFileUploadUrlSchema.safeParse({ ...FILE, category: "PRODUCT_IMAGE" }).error?.issues.map((issue) => issue.message)).toStrictEqual([
			"productId is required for PRODUCT_IMAGE uploads",
		]);
		expect(CreateFileUploadUrlSchema.safeParse({ ...FILE, category: "PLATFORM_BROADCAST_IMAGE" }).error?.issues.map((issue) => issue.message)).toStrictEqual([
			"userId is required for PLATFORM_BROADCAST_IMAGE uploads",
		]);
		expect(CreateFileUploadUrlSchema.safeParse({ ...FILE, category: "USER_AVATAR", userId: USER_ID }).success).toBe(true);
	});
});

describe("parseFileUploadRequest", () => {
	it("checks a request with no tenant against the platform route, and one with a tenant against the tenant route", () => {
		expect(parseFileUploadRequest({ ...FILE, category: "USER_AVATAR", userId: USER_ID })).toMatchObject({ category: "USER_AVATAR", userId: USER_ID });
		expect(parseFileUploadRequest({ ...FILE, category: "MERCHANT_KYB", tenantId: TENANT_ID })).toMatchObject({ category: "MERCHANT_KYB", tenantId: TENANT_ID });
		expect(() => parseFileUploadRequest({ ...FILE, category: "MERCHANT_KYB", tenantId: "not-a-uuid" })).toThrow();
	});
});
