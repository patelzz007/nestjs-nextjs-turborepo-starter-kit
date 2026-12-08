import { ProductListQuerySchema, SampleCategoryListQuerySchema } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { NotFoundError, TransactionalEventCollector } from "@kit/core";
import { ConcurrentModificationError, ResourceNotFoundError } from "@kit/database";
import { z } from "zod";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { InMemoryUnitOfWork } from "../../../../../platform/application/__tests__/fakes/in-memory-unit-of-work";
import { ActorContextSchema, type ActorContext } from "../../../../../platform/application/actor-context";
import type { TransactionScope } from "../../../../../platform/infrastructure/unit-of-work/platform-transactions";
import { BARE_CATEGORY, BARE_PRODUCT, CATEGORY_ID, PRODUCT_ID, ROW_DELETED_AT } from "../../../__tests__/catalog-rows.fixture";
import { CATALOG_READ_OPERATION, CATALOG_WRITE_OPERATION } from "../../../application/catalog.operations";
import { PrismaProductService } from "../prisma-product.service";
import { PrismaSampleCategoryService } from "../prisma-sample-category.service";

/** The `deletedAt` a soft-delete statement stamped. */
const StampSchema = z.object({ data: z.object({ deletedAt: z.number() }) });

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

const OTHER_ID = "9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a";

let prisma: RecordingPrisma;
let transactions: InMemoryUnitOfWork<TransactionScope>;

beforeEach(() => {
	prisma = new RecordingPrisma();
	transactions = new InMemoryUnitOfWork<TransactionScope>({ db: prisma.client, events: new TransactionalEventCollector() });
});

/** The system operation each committed unit of work ran as. */
function operations(): readonly (string | null)[] {
	return transactions.committed.map((entry) => entry.operation);
}

describe("PrismaSampleCategoryService", () => {
	const service = (): PrismaSampleCategoryService => new PrismaSampleCategoryService(transactions);

	it("lists page after page under the read operation, in the service's page shape", async () => {
		prisma.answer("sampleCategory.findMany", [BARE_CATEGORY], [{ ...BARE_CATEGORY, id: OTHER_ID }]).answer("sampleCategory.count", 2);

		const first = await service().list(ACTOR, SampleCategoryListQuerySchema.parse({ limit: "1" }));
		const next = await service().list(ACTOR, SampleCategoryListQuerySchema.parse({ limit: "1", cursor: first.nextCursor }));

		expect(first).toMatchObject({ limit: 1, total: 2, items: [{ id: CATEGORY_ID, isActive: true }] });
		expect(next.items).toMatchObject([{ id: OTHER_ID }]);
		expect(operations()).toStrictEqual([CATALOG_READ_OPERATION, CATALOG_READ_OPERATION]);
	});

	it("reads one live category, and answers 404 for an id with none", async () => {
		prisma.answer("sampleCategory.findFirst", BARE_CATEGORY, null);

		await expect(service().getById(ACTOR, CATEGORY_ID)).resolves.toMatchObject({ id: CATEGORY_ID, sortOrder: 0 });
		await expect(service().getById(ACTOR, OTHER_ID)).rejects.toBeInstanceOf(NotFoundError);

		expect(prisma.argsOf("sampleCategory.findFirst")).toStrictEqual([{ where: { id: CATEGORY_ID, deletedAt: null } }, { where: { id: OTHER_ID, deletedAt: null } }]);
		expect(transactions.rolledBack).toHaveLength(1);
	});

	it("creates one, and many in input order, under the write operation", async () => {
		prisma.answer("sampleCategory.create", BARE_CATEGORY, { ...BARE_CATEGORY, id: OTHER_ID });

		await expect(service().create(ACTOR, { name: "Kitchen", slug: "kitchen" })).resolves.toMatchObject({ id: CATEGORY_ID });
		prisma.answer("sampleCategory.create", BARE_CATEGORY, { ...BARE_CATEGORY, id: OTHER_ID });
		const many = await service().createMany(ACTOR, [
			{ name: "Kitchen", slug: "kitchen" },
			{ name: "Garden", slug: "garden" },
		]);

		expect(many.map((category) => category.id)).toStrictEqual([CATEGORY_ID, OTHER_ID]);
		expect(prisma.argsOf("sampleCategory.create")).toHaveLength(3);
		expect(operations()).toStrictEqual([CATALOG_WRITE_OPERATION, CATALOG_WRITE_OPERATION]);
	});

	it("updates the live row still at the read version, bumping the version", async () => {
		prisma.answer("sampleCategory.findFirst", BARE_CATEGORY).answer("sampleCategory.updateManyAndReturn", [{ ...BARE_CATEGORY, name: "Pantry", version: 2 }]);

		await expect(service().update(ACTOR, CATEGORY_ID, { name: "Pantry", version: 1 })).resolves.toMatchObject({ name: "Pantry", version: 2 });

		expect(prisma.argsOf("sampleCategory.updateManyAndReturn")).toMatchObject([
			{ where: { id: CATEGORY_ID, deletedAt: null, version: 1 }, data: { name: "Pantry", version: { increment: 1 } } },
		]);
	});

	it("answers 404 for an update of a missing category, 409 when another request changed it first, and 404 when it vanished meanwhile", async () => {
		prisma.answer("sampleCategory.findFirst", null);
		await expect(service().update(ACTOR, CATEGORY_ID, { version: 1 })).rejects.toBeInstanceOf(NotFoundError);

		prisma.answer("sampleCategory.findFirst", BARE_CATEGORY).answer("sampleCategory.updateManyAndReturn", []);
		await expect(service().update(ACTOR, CATEGORY_ID, { version: 1 })).rejects.toBeInstanceOf(ConcurrentModificationError);

		prisma.answer("sampleCategory.findFirst", BARE_CATEGORY, null);
		await expect(service().update(ACTOR, CATEGORY_ID, { version: 1 })).rejects.toBeInstanceOf(ResourceNotFoundError);
	});

	it("soft-deletes a category, then its live products with the same deletedAt", async () => {
		prisma.answer("sampleCategory.updateMany", { count: 1 });

		await service().delete(ACTOR, CATEGORY_ID);

		const [categoryDelete] = prisma.argsOf("sampleCategory.updateMany");
		const [productDelete] = prisma.argsOf("product.updateMany");
		expect(categoryDelete).toMatchObject({ where: { id: CATEGORY_ID, deletedAt: null } });
		expect(productDelete).toMatchObject({ where: { categoryId: CATEGORY_ID, deletedAt: null } });
		expect(StampSchema.parse(productDelete).data.deletedAt).toBe(StampSchema.parse(categoryDelete).data.deletedAt);
		expect(prisma.operations()).toStrictEqual(["sampleCategory.updateMany", "product.updateMany"]);
	});

	it("refuses to delete a category that is not live, before touching any product", async () => {
		await expect(service().delete(ACTOR, CATEGORY_ID)).rejects.toBeInstanceOf(ResourceNotFoundError);

		expect(prisma.callsTo("product.updateMany")).toHaveLength(0);
	});

	it("bulk-deletes each distinct id once, all in one unit of work", async () => {
		prisma.answer("sampleCategory.updateMany", { count: 1 });

		await expect(service().deleteMany(ACTOR, [CATEGORY_ID, OTHER_ID, CATEGORY_ID])).resolves.toStrictEqual({ deletedCount: 2 });

		expect(prisma.argsOf("sampleCategory.updateMany")).toMatchObject([{ where: { id: CATEGORY_ID } }, { where: { id: OTHER_ID } }]);
		expect(transactions.committed).toHaveLength(1);
	});

	it("restores a deleted category with exactly the products deleted with it", async () => {
		prisma.answer("sampleCategory.findFirst", { ...BARE_CATEGORY, deletedAt: BigInt(ROW_DELETED_AT) }).answer("sampleCategory.update", BARE_CATEGORY);

		await expect(service().restore(ACTOR, CATEGORY_ID)).resolves.toMatchObject({ id: CATEGORY_ID, deletedAt: null });

		expect(prisma.argsOf("product.updateMany")).toMatchObject([{ where: { categoryId: CATEGORY_ID, deletedAt: BigInt(ROW_DELETED_AT) }, data: { deletedAt: null } }]);
		expect(prisma.argsOf("sampleCategory.update")).toMatchObject([{ where: { id: CATEGORY_ID }, data: { deletedAt: null } }]);
	});

	it("returns a live category unchanged on restore, and answers 404 for an unknown id", async () => {
		prisma.answer("sampleCategory.findFirst", BARE_CATEGORY, null);

		await expect(service().restore(ACTOR, CATEGORY_ID)).resolves.toMatchObject({ id: CATEGORY_ID });
		await expect(service().restore(ACTOR, OTHER_ID)).rejects.toBeInstanceOf(ResourceNotFoundError);

		expect(prisma.callsTo("sampleCategory.update")).toHaveLength(0);
	});
});

describe("PrismaProductService", () => {
	const service = (): PrismaProductService => new PrismaProductService(transactions);

	it("lists page after page under the read operation", async () => {
		prisma.answer("product.findMany", [BARE_PRODUCT], [{ ...BARE_PRODUCT, id: OTHER_ID }]).answer("product.count", 2);

		const first = await service().list(ACTOR, ProductListQuerySchema.parse({ limit: "1" }));
		const next = await service().list(ACTOR, ProductListQuerySchema.parse({ limit: "1", cursor: first.nextCursor }));

		expect(first).toMatchObject({ limit: 1, total: 2, items: [{ id: PRODUCT_ID, price: 12.5 }] });
		expect(next.items).toMatchObject([{ id: OTHER_ID }]);
		expect(operations()).toStrictEqual([CATALOG_READ_OPERATION, CATALOG_READ_OPERATION]);
	});

	it("reads one live product, and answers 404 for an id with none", async () => {
		prisma.answer("product.findFirst", BARE_PRODUCT, null);

		await expect(service().getById(ACTOR, PRODUCT_ID)).resolves.toMatchObject({ id: PRODUCT_ID });
		await expect(service().getById(ACTOR, OTHER_ID)).rejects.toBeInstanceOf(NotFoundError);
	});

	it("creates one, and many in input order", async () => {
		prisma.answer("product.create", BARE_PRODUCT, { ...BARE_PRODUCT, id: OTHER_ID });
		const input = { categoryId: CATEGORY_ID, name: "Mug", price: 12.5, sku: "MUG-1", slug: "mug" };

		await expect(service().create(ACTOR, input)).resolves.toMatchObject({ id: PRODUCT_ID });
		prisma.answer("product.create", BARE_PRODUCT, { ...BARE_PRODUCT, id: OTHER_ID });
		const many = await service().createMany(ACTOR, [input, { ...input, sku: "MUG-2", slug: "mug-2" }]);

		expect(many.map((product) => product.id)).toStrictEqual([PRODUCT_ID, OTHER_ID]);
		expect(operations()).toStrictEqual([CATALOG_WRITE_OPERATION, CATALOG_WRITE_OPERATION]);
	});

	it("updates optimistically: 200 at the read version, 404 when missing, 409 when stale, 404 when it vanished meanwhile", async () => {
		prisma.answer("product.findFirst", BARE_PRODUCT).answer("product.updateManyAndReturn", [{ ...BARE_PRODUCT, version: 2 }]);
		await expect(service().update(ACTOR, PRODUCT_ID, { name: "Cup", version: 1 })).resolves.toMatchObject({ version: 2 });
		expect(prisma.argsOf("product.updateManyAndReturn")).toMatchObject([
			{ where: { id: PRODUCT_ID, deletedAt: null, version: 1 }, data: { name: "Cup", version: { increment: 1 } } },
		]);

		prisma.answer("product.findFirst", null);
		await expect(service().update(ACTOR, PRODUCT_ID, { version: 1 })).rejects.toBeInstanceOf(NotFoundError);

		prisma.answer("product.findFirst", BARE_PRODUCT).answer("product.updateManyAndReturn", []);
		await expect(service().update(ACTOR, PRODUCT_ID, { version: 1 })).rejects.toBeInstanceOf(ConcurrentModificationError);

		prisma.answer("product.findFirst", BARE_PRODUCT, null);
		await expect(service().update(ACTOR, PRODUCT_ID, { version: 1 })).rejects.toBeInstanceOf(ResourceNotFoundError);
	});

	it("soft-deletes one live product, and refuses one that is not live", async () => {
		prisma.answer("product.updateMany", { count: 1 }, { count: 0 });

		await service().delete(ACTOR, PRODUCT_ID);
		await expect(service().delete(ACTOR, PRODUCT_ID)).rejects.toBeInstanceOf(ResourceNotFoundError);

		expect(prisma.argsOf("product.updateMany")).toMatchObject([{ where: { id: PRODUCT_ID, deletedAt: null } }, { where: { id: PRODUCT_ID, deletedAt: null } }]);
	});

	it("bulk-deletes each distinct id once", async () => {
		prisma.answer("product.updateMany", { count: 1 });

		await expect(service().deleteMany(ACTOR, [PRODUCT_ID, PRODUCT_ID, OTHER_ID])).resolves.toStrictEqual({ deletedCount: 2 });
		expect(prisma.argsOf("product.updateMany")).toHaveLength(2);
	});

	it("restores a product by clearing its deletedAt", async () => {
		prisma.answer("product.update", BARE_PRODUCT);

		await expect(service().restore(ACTOR, PRODUCT_ID)).resolves.toMatchObject({ id: PRODUCT_ID, deletedAt: null });
		expect(prisma.argsOf("product.update")).toMatchObject([{ where: { id: PRODUCT_ID }, data: { deletedAt: null } }]);
	});
});
