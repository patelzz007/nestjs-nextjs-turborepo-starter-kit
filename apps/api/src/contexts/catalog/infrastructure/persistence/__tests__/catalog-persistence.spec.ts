import type { Prisma } from "@prisma/client";
import { ProductListQuerySchema, productListQuery, SampleCategoryListQuerySchema, sampleCategoryListQuery } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import type { AuthorizationKernelPort } from "../../../../authorization/public-api";
import { FileCategoryAccessRegistry, FileReferenceGuardRegistry } from "../../../../files/public-api";
import { TransactionalEventCollector } from "../../../../../platform/application/events/transactional-event-collector";
import { InTransactionEventRegistry } from "../../../../../platform/application/events/in-transaction-event-registry";
import { rootRepositoryDb } from "../../../../../platform/infrastructure/persistence/types";
import { CatalogFileRegistrations } from "../catalog-file-registrations";
import { CatalogScopeFactory } from "../catalog-scope.factory";
import { ProductImageFileScopeFactory } from "../prisma-product-image-bindings";
import { buildProductListOrder, buildProductListWhere, PrismaProductRepository } from "../prisma-product.repository";
import { buildSampleCategoryListOrder, buildSampleCategoryListWhere, PrismaSampleCategoryRepository } from "../prisma-sample-category.repository";

const PRODUCT_ID = "0b6f8f5e-6d3b-4a59-9d55-4c3b1f2a7e10";
const CATEGORY_ID = "5f2d1c4b-8a7e-4b6f-9c3d-2e1f0a9b8c7d";
const FILE_ID = "7a1e2b3c-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const NOW = 1_800_000_000_000;
const LATER = 1_800_000_060_000;

/** A product row with every optional column empty, as Prisma reads a minimal insert. */
const BARE_PRODUCT = {
	id: PRODUCT_ID,
	brand: null,
	categoryId: CATEGORY_ID,
	compareAtPrice: null,
	description: null,
	imageUrl: null,
	isActive: null,
	isFeatured: null,
	name: "Mug",
	price: "12.50",
	shortDescription: null,
	sku: "MUG-1",
	slug: "mug",
	stockQuantity: null,
	weightGrams: null,
	version: 1,
	deletedAt: null,
	createdAt: BigInt(NOW),
	updatedAt: BigInt(NOW),
	createdBy: null,
	updatedBy: null,
	deletedBy: null,
};
const FULL_PRODUCT = { ...BARE_PRODUCT, compareAtPrice: "15.00", isActive: false, isFeatured: true, stockQuantity: 4, deletedAt: BigInt(LATER) };

const BARE_CATEGORY = {
	id: CATEGORY_ID,
	description: null,
	isActive: null,
	name: "Kitchen",
	slug: "kitchen",
	sortOrder: null,
	version: 1,
	deletedAt: null,
	createdAt: BigInt(NOW),
	updatedAt: BigInt(NOW),
	createdBy: null,
	updatedBy: null,
	deletedBy: null,
};

describe("PrismaProductRepository", () => {
	const prisma = new RecordingPrisma();
	const products = new PrismaProductRepository(rootRepositoryDb(prisma.client));

	beforeEach(() => {
		prisma.reset();
	});

	it("reads rows with column defaults for empty optional columns", async () => {
		prisma.answer("product.findFirst", BARE_PRODUCT, FULL_PRODUCT);

		await expect(products.findById(PRODUCT_ID)).resolves.toMatchObject({
			isActive: true,
			isFeatured: false,
			stockQuantity: 0,
			compareAtPrice: null,
			deletedAt: null,
			price: 12.5,
		});
		await expect(products.findById(PRODUCT_ID)).resolves.toMatchObject({ isActive: false, isFeatured: true, stockQuantity: 4, compareAtPrice: 15, deletedAt: LATER });
	});

	it("creates with only the fields supplied, and with every one", async () => {
		prisma.answer("product.create", BARE_PRODUCT);

		await products.create({ categoryId: CATEGORY_ID, name: "Mug", price: 12.5, sku: "MUG-1", slug: "mug" });
		await products.create({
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

		expect(prisma.argsOf("product.create")).toStrictEqual([
			{ data: { category: { connect: { id: CATEGORY_ID } }, name: "Mug", price: 12.5, sku: "MUG-1", slug: "mug" } },
			{
				data: {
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
				},
			},
		]);
	});

	it("updates every supplied field at the read version, and nothing else", async () => {
		prisma.answer("product.updateManyAndReturn", [BARE_PRODUCT]);

		await products.update(PRODUCT_ID, {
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
		});
		await products.update(PRODUCT_ID, { version: 2 });

		expect(prisma.argsOf("product.updateManyAndReturn")).toMatchObject([
			{
				where: { id: PRODUCT_ID, deletedAt: null, version: 1 },
				data: { brand: "Acme", categoryId: CATEGORY_ID, compareAtPrice: 15, stockQuantity: 3, weightGrams: 300, version: { increment: 1 } },
			},
			{ where: { version: 2 }, data: { version: { increment: 1 } } },
		]);
	});

	it("lists page after page, soft-deletes and restores", async () => {
		prisma
			.answer("product.findMany", [BARE_PRODUCT], [{ ...BARE_PRODUCT, id: CATEGORY_ID }])
			.answer("product.count", 2)
			.answer("product.updateMany", { count: 1 })
			.answer("product.update", BARE_PRODUCT);

		const first = await products.list(ProductListQuerySchema.parse({ limit: "1" }));
		const next = await products.list(ProductListQuerySchema.parse({ limit: "1", cursor: first.nextCursor }));
		await products.delete(PRODUCT_ID);
		await products.restore(PRODUCT_ID);

		expect(next.items).toMatchObject([{ id: CATEGORY_ID }]);
		expect(prisma.argsOf("product.updateMany")).toMatchObject([{ where: { id: PRODUCT_ID, deletedAt: null } }]);
		expect(prisma.argsOf("product.update")).toMatchObject([{ where: { id: PRODUCT_ID }, data: { deletedAt: null } }]);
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

describe("PrismaSampleCategoryRepository", () => {
	const prisma = new RecordingPrisma();
	const categories = new PrismaSampleCategoryRepository(rootRepositoryDb(prisma.client));

	beforeEach(() => {
		prisma.reset();
	});

	it("reads rows with column defaults, creates and updates only what was supplied", async () => {
		prisma
			.answer("sampleCategory.findFirst", BARE_CATEGORY, { ...BARE_CATEGORY, isActive: false, sortOrder: 3, deletedAt: BigInt(LATER) })
			.answer("sampleCategory.create", BARE_CATEGORY)
			.answer("sampleCategory.updateManyAndReturn", [BARE_CATEGORY]);

		await expect(categories.findById(CATEGORY_ID)).resolves.toMatchObject({ isActive: true, sortOrder: 0, deletedAt: null });
		await expect(categories.findById(CATEGORY_ID)).resolves.toMatchObject({ isActive: false, sortOrder: 3, deletedAt: LATER });
		await categories.create({ name: "Kitchen", slug: "kitchen" });
		await categories.create({ name: "Kitchen", slug: "kitchen", description: "Pots", isActive: true, sortOrder: 2 });
		await categories.update(CATEGORY_ID, { version: 1, name: "Kitchen", slug: "kitchen", description: null, isActive: false, sortOrder: 1 });
		await categories.update(CATEGORY_ID, { version: 2 });

		expect(prisma.argsOf("sampleCategory.create")).toStrictEqual([
			{ data: { name: "Kitchen", slug: "kitchen" } },
			{ data: { name: "Kitchen", slug: "kitchen", description: "Pots", isActive: true, sortOrder: 2 } },
		]);
		expect(prisma.argsOf("sampleCategory.updateManyAndReturn")).toMatchObject([
			{ data: { name: "Kitchen", slug: "kitchen", description: null, isActive: false, sortOrder: 1 } },
			{ where: { version: 2 } },
		]);
	});

	it("lists page after page", async () => {
		prisma.answer("sampleCategory.findMany", [BARE_CATEGORY], [{ ...BARE_CATEGORY, id: PRODUCT_ID }]).answer("sampleCategory.count", 2);

		const first = await categories.list(SampleCategoryListQuerySchema.parse({ limit: "1" }));
		const next = await categories.list(SampleCategoryListQuerySchema.parse({ limit: "1", cursor: first.nextCursor }));

		expect(next.items).toMatchObject([{ id: PRODUCT_ID }]);
	});

	it("soft-deletes a category with its products, and restores both", async () => {
		prisma
			.answer("sampleCategory.updateMany", { count: 1 })
			.answer("product.updateMany", { count: 2 })
			.answer("sampleCategory.findFirst", { ...BARE_CATEGORY, deletedAt: BigInt(LATER) });

		await categories.delete(CATEGORY_ID);
		await categories.restore(CATEGORY_ID);
		await categories.softDelete(CATEGORY_ID);
		prisma.answer("sampleCategory.findFirst", BARE_CATEGORY);
		await expect(categories.restore(CATEGORY_ID)).resolves.toMatchObject({ id: CATEGORY_ID, deletedAt: null });

		expect(prisma.argsOf("product.updateMany")).toMatchObject([
			{ where: { categoryId: CATEGORY_ID, deletedAt: null } },
			{ where: { categoryId: CATEGORY_ID, deletedAt: LATER }, data: { deletedAt: null } },
		]);
		expect(prisma.argsOf("sampleCategory.update")).toMatchObject([{ where: { id: CATEGORY_ID }, data: { deletedAt: null } }]);
	});

	it("maps every filter, the search and every sortable column", () => {
		expect(
			buildSampleCategoryListWhere(SampleCategoryListQuerySchema.parse({ search: "kit", filter: { isActive: { eq: "true" }, createdAt: { lte: String(NOW) } } })).AND,
		).toHaveLength(4);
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
	it("builds the catalog scope on the unit-of-work transaction", () => {
		const events = new TransactionalEventCollector();
		const scope = new CatalogScopeFactory().create(new RecordingPrisma().client, events);

		expect(scope.events).toBe(events);
		expect(scope.products).toBeInstanceOf(PrismaProductRepository);
		expect(scope.sampleCategories).toBeInstanceOf(PrismaSampleCategoryRepository);
	});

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
