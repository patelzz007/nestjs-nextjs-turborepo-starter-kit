import {
	ProductListQuerySchema,
	SampleCategoryListQuerySchema,
	type CreateProductInput,
	type CreateSampleCategoryInput,
	type Product,
	type ProductListQuery,
	type SampleCategory,
	type UpdateProductInput,
	type UpdateSampleCategoryInput,
} from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { ActorContextSchema, type ActorContext } from "../../../../platform/application/actor-context";
import { NotFoundError } from "../../../../platform/application/errors/app-error";
import { TransactionalEventCollector } from "../../../../platform/application/events/transactional-event-collector";
import { InMemoryUnitOfWork } from "../../../../platform/application/__tests__/fakes/in-memory-unit-of-work";
import type { CatalogList, ProductRepository } from "../../domain/repositories/product.repository";
import type { SampleCategoryRepository } from "../../domain/repositories/sample-category.repository";
import type { CatalogScope } from "../catalog-scope";
import { CATALOG_READ_OPERATION, CATALOG_WRITE_OPERATION } from "../catalog.tokens";
import { ProductApplicationService } from "../services/product.application-service";
import { SampleCategoryApplicationService } from "../services/sample-category.application-service";

const ACTOR: ActorContext = ActorContextSchema.parse({
	kind: "user",
	userId: "user-1",
	sessionId: "session-1",
	tenantId: "org-1",
	isSuperAdmin: true,
	accessScope: "tenant",
	impersonatorUserId: null,
	request: { requestId: "corr-1", ip: null, userAgent: null, deviceLabel: null, endpoint: null },
});

const PRODUCT: Product = {
	id: "0b6f8f5e-6d3b-4a59-9d55-4c3b1f2a7e10",
	brand: null,
	categoryId: "5f2d1c4b-8a7e-4b6f-9c3d-2e1f0a9b8c7d",
	compareAtPrice: null,
	description: null,
	imageUrl: null,
	isActive: true,
	isFeatured: false,
	name: "Mug",
	price: 10,
	shortDescription: null,
	sku: "mug-1",
	slug: "mug",
	stockQuantity: 1,
	weightGrams: null,
	version: 1,
	deletedAt: null,
	createdAt: 1_792_195_200_000,
	updatedAt: 1_792_195_200_000,
};

const EMPTY_PAGE: CatalogList<Product> = {
	items: [],
	total: 0,
	page: 1,
	totalPages: 0,
	nextCursor: null,
	hasNext: false,
	hasPrevious: false,
};

class FakeProducts implements ProductRepository {
	public deletedInTransaction = false;
	public constructor(private readonly row: Product | null) {}
	public list(): Promise<CatalogList<Product>> {
		return Promise.resolve(this.row === null ? EMPTY_PAGE : { ...EMPTY_PAGE, items: [this.row], total: 1, totalPages: 1 });
	}
	public findById(): Promise<Product | null> {
		return Promise.resolve(this.row);
	}
	public create(input: CreateProductInput): Promise<Product> {
		return Promise.resolve({ ...PRODUCT, name: input.name, sku: input.sku, slug: input.slug });
	}
	public update(_id: string, input: UpdateProductInput): Promise<Product> {
		return Promise.resolve({ ...PRODUCT, name: input.name ?? PRODUCT.name, version: PRODUCT.version + 1 });
	}
	public delete(): Promise<void> {
		this.deletedInTransaction = true;
		return Promise.resolve();
	}
	public createMany(): Promise<readonly Product[]> {
		return Promise.resolve([PRODUCT]);
	}
	public deleteMany(ids: readonly string[]): Promise<number> {
		return Promise.resolve(ids.length);
	}
	public restore(): Promise<Product> {
		return Promise.resolve(PRODUCT);
	}
}

const CATEGORY: SampleCategory = {
	id: "5f2d1c4b-8a7e-4b6f-9c3d-2e1f0a9b8c7d",
	description: null,
	isActive: true,
	name: "Mugs",
	slug: "mugs",
	sortOrder: 0,
	version: 1,
	deletedAt: null,
	createdAt: 1_792_195_200_000,
	updatedAt: 1_792_195_200_000,
};

class FakeCategories implements SampleCategoryRepository {
	public deleteCalls = 0;
	public constructor(private readonly row: SampleCategory | null = null) {}
	public list(): Promise<CatalogList<SampleCategory>> {
		return Promise.resolve(this.row === null ? EMPTY_CATEGORIES : { ...EMPTY_CATEGORIES, items: [this.row], total: 1, totalPages: 1 });
	}
	public findById(): Promise<SampleCategory | null> {
		return Promise.resolve(this.row);
	}
	public create(input: CreateSampleCategoryInput): Promise<SampleCategory> {
		return Promise.resolve({ ...CATEGORY, name: input.name, slug: input.slug });
	}
	public update(_id: string, input: UpdateSampleCategoryInput): Promise<SampleCategory> {
		return Promise.resolve({ ...CATEGORY, name: input.name ?? CATEGORY.name, version: CATEGORY.version + 1 });
	}
	public delete(): Promise<void> {
		this.deleteCalls += 1;
		return Promise.resolve();
	}
	public createMany(inputs: readonly CreateSampleCategoryInput[]): Promise<readonly SampleCategory[]> {
		return Promise.resolve(inputs.map((input) => ({ ...CATEGORY, name: input.name, slug: input.slug })));
	}
	public deleteMany(ids: readonly string[]): Promise<number> {
		return Promise.resolve(ids.length);
	}
	public restore(): Promise<SampleCategory> {
		return Promise.resolve(CATEGORY);
	}
}

const EMPTY_CATEGORIES: CatalogList<SampleCategory> = { items: [], total: 0, page: 1, totalPages: 0, nextCursor: null, hasNext: false, hasPrevious: false };

function scope(products: FakeProducts, sampleCategories: FakeCategories): CatalogScope {
	return { products, sampleCategories, events: new TransactionalEventCollector() };
}

const QUERY: ProductListQuery = ProductListQuerySchema.parse({});

describe("ProductApplicationService", () => {
	it("reads through the catalog read operation and returns the rehydrated record", async () => {
		const products = new FakeProducts(PRODUCT);
		const unitOfWork = new InMemoryUnitOfWork(scope(products, new FakeCategories()));
		const service = new ProductApplicationService(unitOfWork);

		await expect(service.getById(ACTOR, PRODUCT.id)).resolves.toBe(PRODUCT);
		expect(unitOfWork.committed).toEqual([{ actor: ACTOR, operation: CATALOG_READ_OPERATION }]);
	});

	it("rolls the unit of work back when the product is missing", async () => {
		const unitOfWork = new InMemoryUnitOfWork(scope(new FakeProducts(null), new FakeCategories()));
		const service = new ProductApplicationService(unitOfWork);

		await expect(service.getById(ACTOR, PRODUCT.id)).rejects.toBeInstanceOf(NotFoundError);
		expect(unitOfWork.rolledBack).toEqual([ACTOR]);
		expect(unitOfWork.committed).toEqual([]);
	});

	it("writes through the catalog write operation", async () => {
		const unitOfWork = new InMemoryUnitOfWork(scope(new FakeProducts(PRODUCT), new FakeCategories()));
		const service = new ProductApplicationService(unitOfWork);

		await service.list(ACTOR, QUERY);
		await service.delete(ACTOR, PRODUCT.id);

		const [read, write] = unitOfWork.committed;
		expect(read?.operation).toBe(CATALOG_READ_OPERATION);
		expect(write?.operation).toBe(CATALOG_WRITE_OPERATION);
	});

	it("lists, creates, updates, bulk-creates, bulk-deletes and restores products", async () => {
		const service = new ProductApplicationService(new InMemoryUnitOfWork(scope(new FakeProducts(PRODUCT), new FakeCategories())));

		await expect(service.list(ACTOR, QUERY)).resolves.toMatchObject({ items: [PRODUCT], total: 1 });
		await expect(service.create(ACTOR, { name: "Cup", sku: "cup-1", slug: "cup", categoryId: PRODUCT.categoryId, price: 5 })).resolves.toMatchObject({ name: "Cup" });
		await expect(service.update(ACTOR, PRODUCT.id, { name: "Big mug", version: 1 })).resolves.toMatchObject({ name: "Big mug", version: 2 });
		await expect(service.createMany(ACTOR, [])).resolves.toEqual([PRODUCT]);
		await expect(service.deleteMany(ACTOR, [PRODUCT.id, "other"])).resolves.toMatchObject({ deletedCount: 2 });
		await expect(service.restore(ACTOR, PRODUCT.id)).resolves.toBe(PRODUCT);
	});

	it("refuses to update a product that doesn't exist", async () => {
		const service = new ProductApplicationService(new InMemoryUnitOfWork(scope(new FakeProducts(null), new FakeCategories())));

		await expect(service.update(ACTOR, PRODUCT.id, { name: "Big mug", version: 1 })).rejects.toBeInstanceOf(NotFoundError);
	});
});

describe("SampleCategoryApplicationService", () => {
	it("soft-deletes inside one unit-of-work transaction", async () => {
		const categories = new FakeCategories();
		const unitOfWork = new InMemoryUnitOfWork(scope(new FakeProducts(null), categories));
		const service = new SampleCategoryApplicationService(unitOfWork);

		await service.delete(ACTOR, "5f2d1c4b-8a7e-4b6f-9c3d-2e1f0a9b8c7d");

		expect(categories.deleteCalls).toBe(1);
		expect(unitOfWork.committed).toEqual([{ actor: ACTOR, operation: CATALOG_WRITE_OPERATION }]);
	});

	it("lists, reads, creates, updates, bulk-creates, bulk-deletes and restores categories", async () => {
		const service = new SampleCategoryApplicationService(new InMemoryUnitOfWork(scope(new FakeProducts(null), new FakeCategories(CATEGORY))));

		await expect(service.list(ACTOR, SampleCategoryListQuerySchema.parse({}))).resolves.toMatchObject({ items: [CATEGORY], total: 1 });
		await expect(service.getById(ACTOR, CATEGORY.id)).resolves.toBe(CATEGORY);
		await expect(service.create(ACTOR, { name: "Plates", slug: "plates" })).resolves.toMatchObject({ name: "Plates" });
		await expect(service.update(ACTOR, CATEGORY.id, { name: "Big mugs", version: 1 })).resolves.toMatchObject({ name: "Big mugs", version: 2 });
		await expect(service.createMany(ACTOR, [{ name: "Bowls", slug: "bowls" }])).resolves.toMatchObject([{ name: "Bowls" }]);
		await expect(service.deleteMany(ACTOR, [CATEGORY.id])).resolves.toMatchObject({ deletedCount: 1 });
		await expect(service.restore(ACTOR, CATEGORY.id)).resolves.toBe(CATEGORY);
	});

	it("answers 404 for reading or updating a category that doesn't exist", async () => {
		const service = new SampleCategoryApplicationService(new InMemoryUnitOfWork(scope(new FakeProducts(null), new FakeCategories())));

		await expect(service.getById(ACTOR, CATEGORY.id)).rejects.toBeInstanceOf(NotFoundError);
		await expect(service.update(ACTOR, CATEGORY.id, { name: "Big mugs", version: 1 })).rejects.toBeInstanceOf(NotFoundError);
	});
});
