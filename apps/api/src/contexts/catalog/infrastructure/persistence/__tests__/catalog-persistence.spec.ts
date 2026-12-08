import { Prisma } from "@prisma/client";
import { ProductListQuerySchema, productListQuery, SampleCategoryListQuerySchema, sampleCategoryListQuery } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import type { AuthorizationKernelPort } from "../../../../authorization/public-api";
import { FileCategoryAccessRegistry, FileReferenceGuardRegistry } from "../../../../files/public-api";
import { InTransactionEventRegistry } from "@kit/core";
import { CatalogFileRegistrations } from "../catalog-file-registrations";
import { ProductImageFileScopeFactory } from "../prisma-product-image-bindings";
import { BARE_CATEGORY, BARE_PRODUCT, CATEGORY_ID, PRODUCT_ID, ROW_CREATED_AT, ROW_DELETED_AT } from "../../../__tests__/catalog-rows.fixture";
import { buildProductListOrder, buildProductListWhere, toProduct, toProductCreateData, toProductUpdateData } from "../product.prisma";
import {
	buildSampleCategoryListOrder,
	buildSampleCategoryListWhere,
	toSampleCategory,
	toSampleCategoryCreateData,
	toSampleCategoryUpdateData,
} from "../sample-category.prisma";

const FILE_ID = "7a1e2b3c-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const NOW = ROW_CREATED_AT;
const LATER = ROW_DELETED_AT;

describe("product rows ↔ contract", () => {
	it("reads rows with column defaults for empty optional columns, and every filled one as it is", () => {
		expect(toProduct(BARE_PRODUCT)).toMatchObject({ isActive: true, isFeatured: false, stockQuantity: 0, compareAtPrice: null, deletedAt: null, price: 12.5, createdAt: NOW });
		expect(
			toProduct({ ...BARE_PRODUCT, compareAtPrice: new Prisma.Decimal("15.00"), isActive: false, isFeatured: true, stockQuantity: 4, deletedAt: BigInt(LATER) }),
		).toMatchObject({
			isActive: false,
			isFeatured: true,
			stockQuantity: 4,
			compareAtPrice: 15,
			deletedAt: LATER,
		});
	});

	it("creates with only the fields supplied (column defaults apply), and with every one", () => {
		expect(toProductCreateData({ categoryId: CATEGORY_ID, name: "Mug", price: 12.5, sku: "MUG-1", slug: "mug" })).toStrictEqual({
			category: { connect: { id: CATEGORY_ID } },
			name: "Mug",
			price: 12.5,
			sku: "MUG-1",
			slug: "mug",
		});
		expect(
			toProductCreateData({
				brand: "Acme",
				categoryId: CATEGORY_ID,
				compareAtPrice: 15,
				description: "A mug",
				imageUrl: "https://cdn.test/mug.png",
				isActive: true,
				isFeatured: false,
				name: "Mug",
				price: 12.5,
				shortDescription: "Mug",
				sku: "MUG-1",
				slug: "mug",
				stockQuantity: 3,
				weightGrams: 300,
			}),
		).toStrictEqual({
			brand: "Acme",
			category: { connect: { id: CATEGORY_ID } },
			compareAtPrice: 15,
			description: "A mug",
			imageUrl: "https://cdn.test/mug.png",
			isActive: true,
			isFeatured: false,
			name: "Mug",
			price: 12.5,
			shortDescription: "Mug",
			sku: "MUG-1",
			slug: "mug",
			stockQuantity: 3,
			weightGrams: 300,
		});
	});

	it("updates every supplied field (the category as its column) and nothing else, never the version", () => {
		expect(
			toProductUpdateData({
				version: 1,
				brand: "Acme",
				categoryId: CATEGORY_ID,
				compareAtPrice: 15,
				description: "A mug",
				imageUrl: "https://cdn.test/mug.png",
				isActive: true,
				isFeatured: false,
				name: "Mug",
				price: 12.5,
				shortDescription: "Mug",
				sku: "MUG-1",
				slug: "mug",
				stockQuantity: 3,
				weightGrams: 300,
			}),
		).toStrictEqual({
			brand: "Acme",
			categoryId: CATEGORY_ID,
			compareAtPrice: 15,
			description: "A mug",
			imageUrl: "https://cdn.test/mug.png",
			isActive: true,
			isFeatured: false,
			name: "Mug",
			price: 12.5,
			shortDescription: "Mug",
			sku: "MUG-1",
			slug: "mug",
			stockQuantity: 3,
			weightGrams: 300,
		});
		expect(toProductUpdateData({ version: 2 })).toStrictEqual({});
	});

	it("maps every filter, the search and every sortable column", () => {
		const where = buildProductListWhere(
			ProductListQuerySchema.parse({
				search: "mug",
				filter: {
					isActive: { eq: "true" },
					isFeatured: { eq: "false" },
					categoryId: { eq: CATEGORY_ID },
					brand: { contains: "ac" },
					price: { gte: "1" },
					stockQuantity: { lte: "9" },
					createdAt: { gte: String(NOW) },
				},
			}),
		);

		expect(where.AND).toHaveLength(9);
		expect(productListQuery.sortable.map((field: string): number => buildProductListOrder(ProductListQuerySchema.parse({ sort: field })).orderBy.length)).toStrictEqual(
			productListQuery.sortable.map((): number => 2),
		);
	});
});

describe("sample category rows ↔ contract", () => {
	it("reads rows with column defaults, and every filled one as it is", () => {
		expect(toSampleCategory(BARE_CATEGORY)).toMatchObject({ isActive: true, sortOrder: 0, deletedAt: null });
		expect(toSampleCategory({ ...BARE_CATEGORY, isActive: false, sortOrder: 3, deletedAt: BigInt(LATER) })).toMatchObject({ isActive: false, sortOrder: 3, deletedAt: LATER });
	});

	it("creates and updates only what was supplied, never the version", () => {
		expect(toSampleCategoryCreateData({ name: "Kitchen", slug: "kitchen" })).toStrictEqual({ name: "Kitchen", slug: "kitchen" });
		expect(toSampleCategoryCreateData({ name: "Kitchen", slug: "kitchen", description: "Pots", isActive: true, sortOrder: 2 })).toStrictEqual({
			name: "Kitchen",
			slug: "kitchen",
			description: "Pots",
			isActive: true,
			sortOrder: 2,
		});
		expect(toSampleCategoryUpdateData({ version: 1, name: "Kitchen", slug: "kitchen", description: null, isActive: false, sortOrder: 1 })).toStrictEqual({
			name: "Kitchen",
			slug: "kitchen",
			description: null,
			isActive: false,
			sortOrder: 1,
		});
		expect(toSampleCategoryUpdateData({ version: 2 })).toStrictEqual({});
	});

	it("maps every filter, the search and every sortable column", () => {
		expect(
			buildSampleCategoryListWhere(SampleCategoryListQuerySchema.parse({ search: "kit", filter: { isActive: { eq: "true" }, createdAt: { lte: String(NOW) } } })).AND,
		).toHaveLength(4);
		expect(buildSampleCategoryListWhere(SampleCategoryListQuerySchema.parse({})).AND).toHaveLength(1);
		expect(
			sampleCategoryListQuery.sortable.map((field: string): number => buildSampleCategoryListOrder(SampleCategoryListQuerySchema.parse({ sort: field })).orderBy.length),
		).toStrictEqual(sampleCategoryListQuery.sortable.map((): number => 2));
	});
});

describe("catalog's gallery bindings", () => {
	const prisma = new RecordingPrisma();
	const bindings = new ProductImageFileScopeFactory().create(prisma.client).productImages;

	beforeEach(() => {
		prisma.reset();
	});

	it("appends an image after the gallery's last one, primary only when none is", async () => {
		prisma.answer("$queryRaw", [{ id: PRODUCT_ID }]).answer(
			"productImage.findMany",
			[],
			[
				{ isPrimary: true, sortOrder: 0 },
				{ isPrimary: false, sortOrder: 4 },
			],
		);

		await expect(bindings.appendToGallery(PRODUCT_ID, FILE_ID)).resolves.toBe(true);
		await expect(bindings.appendToGallery(PRODUCT_ID, FILE_ID)).resolves.toBe(true);

		expect(prisma.argsOf("productImage.create")).toMatchObject([{ data: { sortOrder: 0, isPrimary: true } }, { data: { sortOrder: 5, isPrimary: false } }]);
	});

	it("binds nothing to a product that is gone", async () => {
		prisma.answer("$queryRaw", []);

		await expect(bindings.appendToGallery(PRODUCT_ID, FILE_ID)).resolves.toBe(false);
		expect(prisma.callsTo("productImage.create")).toHaveLength(0);
	});

	it("releases a deleted file's gallery rows", async () => {
		await bindings.releaseFile(FILE_ID, "user-1", LATER);

		expect(prisma.argsOf("productImage.updateMany")).toStrictEqual([
			{ where: { fileId: FILE_ID, isDeleted: false }, data: { isDeleted: true, deletedAt: BigInt(LATER), deletedBy: "user-1", updatedAt: BigInt(LATER), isPrimary: false } },
		]);
	});
});

describe("catalog's wiring", () => {
	it("registers the product-image access rule, both file-event handlers and the deletion guard", () => {
		const handlers = new InTransactionEventRegistry<Prisma.TransactionClient>();
		const guards = new FileReferenceGuardRegistry<Prisma.TransactionClient>();
		const unconsulted = new Error("the kernel is not consulted while registering");
		const kernel: AuthorizationKernelPort = {
			can: (): ReturnType<AuthorizationKernelPort["can"]> => Promise.reject(unconsulted),
			authorize: (): ReturnType<AuthorizationKernelPort["authorize"]> => Promise.reject(unconsulted),
			explain: (): ReturnType<AuthorizationKernelPort["explain"]> => Promise.reject(unconsulted),
		};

		new CatalogFileRegistrations(handlers, guards, new FileCategoryAccessRegistry(), kernel).onModuleInit();

		expect(handlers.snapshot()).toHaveLength(2);
		expect(guards.deletionScopeFor("PRODUCT_IMAGE")).toBe("system-operation");
	});
});
