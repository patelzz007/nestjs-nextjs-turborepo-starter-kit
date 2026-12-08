// ============================================
// catalog/infrastructure/persistence/prisma-product.service.ts — product CRUD
// ============================================
// Controller → `ProductApplicationService` (the port) → this adapter → Prisma, inside one RLS-scoped transaction
// (`PlatformTransactions`), like the sample-category adapter. Explicit behaviour: optimistic locking (404 vs 409 on a failed update), soft delete and
// restore, and all-or-nothing batches. Product images are bound by the files context's in-transaction events
// (`event-handlers/in-transaction`), not here.

import { Inject, Injectable } from "@nestjs/common";

import {
	nowEpochMs,
	type BulkDeleteResult,
	type CreateProductInput,
	type PaginatedServiceResult,
	type Product,
	type ProductListQuery,
	type UpdateProductInput,
} from "@workspace/shared";

import { fetchListPage, mapListResult, ResourceNotFoundError, toPaginatedServiceResult } from "@kit/database";
import type { ActorContext } from "../../../../platform/application/actor-context";
import type { UnitOfWork } from "../../../../platform/application/unit-of-work.port";
import { PlatformTransactions, type TransactionScope } from "../../../../platform/infrastructure/unit-of-work/platform-transactions";
import { buildProductListOrder, buildProductListWhere, PRODUCT_LIST_KEYSET, toProduct, toProductCreateData, toProductUpdateData } from "./product.prisma";
import { CATALOG_READ_OPERATION, CATALOG_WRITE_OPERATION } from "../../application/catalog.operations";
import { missingCatalogResource, missingOrStale } from "../../application/services/missing-catalog-resource";
import { ProductApplicationService } from "../../application/services/product.application-service";

/**
 * The Prisma implementation of the product use cases.
 *
 * How to use: never directly — `CatalogModule` binds it to the port
 * (`{ provide: ProductApplicationService, useExisting: PrismaProductService }`). Tests construct it with a recording
 * unit of work.
 * Where to use: the catalog module only.
 * Principles: inheritance from an abstract port (Liskov substitution); single responsibility (product persistence
 * only); dependency inversion (it depends on the `UnitOfWork` contract `PlatformTransactions` implements);
 * open/closed (a new use case is a new method).
 */
@Injectable()
export class PrismaProductService extends ProductApplicationService {
	/**
	 * @param transactions - Opens the RLS-scoped transaction every method runs in.
	 */
	public constructor(@Inject(PlatformTransactions) private readonly transactions: UnitOfWork<TransactionScope>) {
		super();
	}

	/**
	 * One page of live products (offset or keyset), filtered, searched and sorted by the whitelist.
	 *
	 * @param actor - Who is asking.
	 * @param query - The validated list query.
	 * @returns The page in the service shape the response interceptor turns into `data` + `meta`.
	 */
	public async list(actor: ActorContext, query: ProductListQuery): Promise<PaginatedServiceResult<Product>> {
		return this.transactions.runSystemOperation(CATALOG_READ_OPERATION, actor, async ({ db }: TransactionScope): Promise<PaginatedServiceResult<Product>> => {
			const page = await fetchListPage(query, {
				where: buildProductListWhere(query),
				order: buildProductListOrder(query),
				keyset: PRODUCT_LIST_KEYSET,
				and: (left, right) => ({ AND: [left, right] }),
				count: (where) => db.product.count({ where }),
				findMany: (args) => db.product.findMany(args),
			});
			return toPaginatedServiceResult(mapListResult(page, toProduct), query);
		});
	}

	/**
	 * One live product.
	 *
	 * @param actor - Who is asking.
	 * @param id - The product id.
	 * @returns The product.
	 * @throws NotFoundError when there is no live product with `id`.
	 */
	public async getById(actor: ActorContext, id: string): Promise<Product> {
		return this.transactions.runSystemOperation(CATALOG_READ_OPERATION, actor, async ({ db }: TransactionScope): Promise<Product> => {
			const row = await db.product.findFirst({ where: { id, deletedAt: null } });
			if (row === null) {
				throw missingCatalogResource(id);
			}
			return toProduct(row);
		});
	}

	/**
	 * Creates one product in its category. Duplicate sku / slug are refused by the database's unique constraints.
	 *
	 * @param actor - Who is acting.
	 * @param input - The validated create body.
	 * @returns The created product.
	 */
	public async create(actor: ActorContext, input: CreateProductInput): Promise<Product> {
		return this.transactions.runSystemOperation(CATALOG_WRITE_OPERATION, actor, async ({ db }: TransactionScope): Promise<Product> => {
			return toProduct(await db.product.create({ data: toProductCreateData(input) }));
		});
	}

	/**
	 * Updates one product with optimistic locking: one conditional statement that applies only while the row is live
	 * and still at `input.version`, bumping the version.
	 *
	 * @param actor - Who is acting.
	 * @param id - The product id.
	 * @param input - The fields to change and the version the client read.
	 * @returns The updated product.
	 * @throws NotFoundError when the product does not exist; ResourceNotFoundError / ConcurrentModificationError when
	 * it was deleted or changed between the read and the update.
	 */
	public async update(actor: ActorContext, id: string, input: UpdateProductInput): Promise<Product> {
		return this.transactions.runSystemOperation(CATALOG_WRITE_OPERATION, actor, async ({ db }: TransactionScope): Promise<Product> => {
			if ((await db.product.findFirst({ where: { id, deletedAt: null } })) === null) {
				throw missingCatalogResource(id);
			}
			const [updated] = await db.product.updateManyAndReturn({
				where: { id, deletedAt: null, version: input.version },
				data: { ...toProductUpdateData(input), version: { increment: 1 }, updatedAt: nowEpochMs() },
			});
			if (updated === undefined) {
				throw missingOrStale(await db.product.findFirst({ where: { id, deletedAt: null } }), id);
			}
			return toProduct(updated);
		});
	}

	/**
	 * Soft-deletes one live product.
	 *
	 * @param actor - Who is acting.
	 * @param id - The product id.
	 * @throws ResourceNotFoundError when there is no live product with `id`.
	 */
	public async delete(actor: ActorContext, id: string): Promise<void> {
		await this.transactions.runSystemOperation(CATALOG_WRITE_OPERATION, actor, async ({ db }: TransactionScope): Promise<void> => {
			await softDeleteProduct(db, id);
		});
	}

	/**
	 * Creates every product in one transaction (all or nothing), in input order.
	 *
	 * @param actor - Who is acting.
	 * @param inputs - The validated create bodies.
	 * @returns The created products, in input order.
	 */
	public async createMany(actor: ActorContext, inputs: readonly CreateProductInput[]): Promise<readonly Product[]> {
		return this.transactions.runSystemOperation(CATALOG_WRITE_OPERATION, actor, async ({ db }: TransactionScope): Promise<readonly Product[]> => {
			const created: Product[] = [];
			for (const input of inputs) {
				created.push(toProduct(await db.product.create({ data: toProductCreateData(input) })));
			}
			return created;
		});
	}

	/**
	 * Soft-deletes every id in one transaction. A missing or already-deleted id fails the whole batch with a 404 for
	 * that id; duplicate ids count once.
	 *
	 * @param actor - Who is acting.
	 * @param ids - The product ids.
	 * @returns How many products were deleted.
	 */
	public async deleteMany(actor: ActorContext, ids: readonly string[]): Promise<BulkDeleteResult> {
		const uniqueIds: readonly string[] = [...new Set(ids)];
		return this.transactions.runSystemOperation(CATALOG_WRITE_OPERATION, actor, async ({ db }: TransactionScope): Promise<BulkDeleteResult> => {
			for (const id of uniqueIds) {
				await softDeleteProduct(db, id);
			}
			return { deletedCount: uniqueIds.length };
		});
	}

	/**
	 * Brings a soft-deleted product back (a live one is returned with a fresh `updatedAt`).
	 *
	 * @param actor - Who is acting.
	 * @param id - The product id.
	 * @returns The live product.
	 * @throws Prisma's record-not-found error (answered 404) when no product has `id`.
	 */
	public async restore(actor: ActorContext, id: string): Promise<Product> {
		return this.transactions.runSystemOperation(CATALOG_WRITE_OPERATION, actor, async ({ db }: TransactionScope): Promise<Product> => {
			return toProduct(await db.product.update({ where: { id }, data: { deletedAt: null, updatedAt: nowEpochMs() } }));
		});
	}
}

/**
 * Soft-deletes one live product in one conditional statement (race-safe: a product another request already deleted
 * matches nothing).
 *
 * Principle: one private step shared by `delete` and `deleteMany` (DRY).
 *
 * @param db - The transaction client.
 * @param id - The product id.
 * @throws ResourceNotFoundError when there is no live product with `id`.
 */
async function softDeleteProduct(db: TransactionScope["db"], id: string): Promise<void> {
	const deletedAt = nowEpochMs();
	const { count } = await db.product.updateMany({ where: { id, deletedAt: null }, data: { deletedAt, updatedAt: deletedAt } });
	if (count === 0) {
		throw new ResourceNotFoundError(id);
	}
}
