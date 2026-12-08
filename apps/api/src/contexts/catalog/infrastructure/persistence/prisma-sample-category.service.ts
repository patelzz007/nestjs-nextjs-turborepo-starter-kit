// ============================================
// catalog/infrastructure/persistence/prisma-sample-category.service.ts — the golden CRUD example
// ============================================
// Controller → `SampleCategoryApplicationService` (the port) → this adapter → Prisma, inside one RLS-scoped
// transaction (`PlatformTransactions`). That is the whole path: no generic repository engine, entity wrapper,
// scope, scope factory, Symbol token or factory provider (architecture simplification, step 3). What stays
// explicit, because it is real behaviour:
//   - optimistic locking: an update applies only to the live row still at the version the client read; when nothing
//     matched, a second read tells "gone" (404) from "changed by someone else" (409);
//   - soft delete, cascading to the category's products with one shared `deletedAt`, so a restore brings back
//     exactly the products deleted with it;
//   - batches (create many, delete many) are all-or-nothing: they run in the same transaction.
// The catalog tables are bypass-only (no tenant column), so every call runs as an allowlisted system operation.

import { Inject, Injectable } from "@nestjs/common";

import {
	nowEpochMs,
	type BulkDeleteResult,
	type CreateSampleCategoryInput,
	type PaginatedServiceResult,
	type SampleCategory,
	type SampleCategoryListQuery,
	type UpdateSampleCategoryInput,
} from "@workspace/shared";

import { fetchListPage, mapListResult, ResourceNotFoundError, toPaginatedServiceResult } from "@kit/database";
import type { ActorContext } from "../../../../platform/application/actor-context";
import type { UnitOfWork } from "../../../../platform/application/unit-of-work.port";
import { PlatformTransactions, type TransactionScope } from "../../../../platform/infrastructure/unit-of-work/platform-transactions";
import {
	buildSampleCategoryListOrder,
	buildSampleCategoryListWhere,
	SAMPLE_CATEGORY_LIST_KEYSET,
	toSampleCategory,
	toSampleCategoryCreateData,
	toSampleCategoryUpdateData,
} from "./sample-category.prisma";
import { CATALOG_READ_OPERATION, CATALOG_WRITE_OPERATION } from "../../application/catalog.operations";
import { missingCatalogResource, missingOrStale } from "../../application/services/missing-catalog-resource";
import { SampleCategoryApplicationService } from "../../application/services/sample-category.application-service";

/**
 * The Prisma implementation of the sample-category use cases.
 *
 * How to use: never directly — `CatalogModule` binds it to the port
 * (`{ provide: SampleCategoryApplicationService, useExisting: PrismaSampleCategoryService }`), and controllers inject the
 * port. Tests construct it with a recording unit of work.
 * Where to use: the catalog module only.
 * Principles: inheritance from an abstract port (Liskov substitution: same methods, same documented errors);
 * single responsibility (sample-category persistence only); dependency inversion (it depends on the `UnitOfWork`
 * contract `PlatformTransactions` implements, so tests pass a recording one); open/closed (a new use case is a new
 * method, the transaction plumbing does not change).
 */
@Injectable()
export class PrismaSampleCategoryService extends SampleCategoryApplicationService {
	/**
	 * @param transactions - Opens the RLS-scoped transaction every method runs in.
	 */
	public constructor(@Inject(PlatformTransactions) private readonly transactions: UnitOfWork<TransactionScope>) {
		super();
	}

	/**
	 * One page of live categories (offset or keyset), filtered, searched and sorted by the whitelist.
	 *
	 * @param actor - Who is asking.
	 * @param query - The validated list query.
	 * @returns The page in the service shape the response interceptor turns into `data` + `meta`.
	 */
	public async list(actor: ActorContext, query: SampleCategoryListQuery): Promise<PaginatedServiceResult<SampleCategory>> {
		return this.transactions.runSystemOperation(CATALOG_READ_OPERATION, actor, async ({ db }: TransactionScope): Promise<PaginatedServiceResult<SampleCategory>> => {
			const page = await fetchListPage(query, {
				where: buildSampleCategoryListWhere(query),
				order: buildSampleCategoryListOrder(query),
				keyset: SAMPLE_CATEGORY_LIST_KEYSET,
				and: (left, right) => ({ AND: [left, right] }),
				count: (where) => db.sampleCategory.count({ where }),
				findMany: (args) => db.sampleCategory.findMany(args),
			});
			return toPaginatedServiceResult(mapListResult(page, toSampleCategory), query);
		});
	}

	/**
	 * One live category.
	 *
	 * @param actor - Who is asking.
	 * @param id - The category id.
	 * @returns The category.
	 * @throws NotFoundError when there is no live category with `id`.
	 */
	public async getById(actor: ActorContext, id: string): Promise<SampleCategory> {
		return this.transactions.runSystemOperation(CATALOG_READ_OPERATION, actor, async ({ db }: TransactionScope): Promise<SampleCategory> => {
			const row = await db.sampleCategory.findFirst({ where: { id, deletedAt: null } });
			if (row === null) {
				throw missingCatalogResource(id);
			}
			return toSampleCategory(row);
		});
	}

	/**
	 * Creates one category. A duplicate slug is refused by the database's unique constraint.
	 *
	 * @param actor - Who is acting.
	 * @param input - The validated create body.
	 * @returns The created category.
	 */
	public async create(actor: ActorContext, input: CreateSampleCategoryInput): Promise<SampleCategory> {
		return this.transactions.runSystemOperation(CATALOG_WRITE_OPERATION, actor, async ({ db }: TransactionScope): Promise<SampleCategory> => {
			return toSampleCategory(await db.sampleCategory.create({ data: toSampleCategoryCreateData(input) }));
		});
	}

	/**
	 * Updates one category with optimistic locking: one conditional statement that applies only while the row is
	 * live and still at `input.version`, bumping the version (race-safe by construction, never read-then-write).
	 *
	 * @param actor - Who is acting.
	 * @param id - The category id.
	 * @param input - The fields to change and the version the client read.
	 * @returns The updated category.
	 * @throws NotFoundError when the category does not exist; ResourceNotFoundError / ConcurrentModificationError
	 * when it was deleted or changed between the read and the update.
	 */
	public async update(actor: ActorContext, id: string, input: UpdateSampleCategoryInput): Promise<SampleCategory> {
		return this.transactions.runSystemOperation(CATALOG_WRITE_OPERATION, actor, async ({ db }: TransactionScope): Promise<SampleCategory> => {
			if ((await db.sampleCategory.findFirst({ where: { id, deletedAt: null } })) === null) {
				throw missingCatalogResource(id);
			}
			const [updated] = await db.sampleCategory.updateManyAndReturn({
				where: { id, deletedAt: null, version: input.version },
				data: { ...toSampleCategoryUpdateData(input), version: { increment: 1 }, updatedAt: nowEpochMs() },
			});
			if (updated === undefined) {
				throw missingOrStale(await db.sampleCategory.findFirst({ where: { id, deletedAt: null } }), id);
			}
			return toSampleCategory(updated);
		});
	}

	/**
	 * Soft-deletes the category and its live products in the one transaction.
	 *
	 * @param actor - Who is acting.
	 * @param id - The category id.
	 * @throws ResourceNotFoundError when there is no live category with `id`.
	 */
	public async delete(actor: ActorContext, id: string): Promise<void> {
		await this.transactions.runSystemOperation(CATALOG_WRITE_OPERATION, actor, async ({ db }: TransactionScope): Promise<void> => {
			await softDeleteCategory(db, id);
		});
	}

	/**
	 * Creates every category in one transaction (all or nothing), in input order.
	 *
	 * @param actor - Who is acting.
	 * @param inputs - The validated create bodies.
	 * @returns The created categories, in input order.
	 */
	public async createMany(actor: ActorContext, inputs: readonly CreateSampleCategoryInput[]): Promise<readonly SampleCategory[]> {
		return this.transactions.runSystemOperation(CATALOG_WRITE_OPERATION, actor, async ({ db }: TransactionScope): Promise<readonly SampleCategory[]> => {
			const created: SampleCategory[] = [];
			for (const input of inputs) {
				created.push(toSampleCategory(await db.sampleCategory.create({ data: toSampleCategoryCreateData(input) })));
			}
			return created;
		});
	}

	/**
	 * Soft-deletes every id (with its products) in one transaction. A missing or already-deleted id fails the whole
	 * batch with a 404 for that id; duplicate ids count once.
	 *
	 * @param actor - Who is acting.
	 * @param ids - The category ids.
	 * @returns How many categories were deleted.
	 */
	public async deleteMany(actor: ActorContext, ids: readonly string[]): Promise<BulkDeleteResult> {
		const uniqueIds: readonly string[] = [...new Set(ids)];
		return this.transactions.runSystemOperation(CATALOG_WRITE_OPERATION, actor, async ({ db }: TransactionScope): Promise<BulkDeleteResult> => {
			for (const id of uniqueIds) {
				await softDeleteCategory(db, id);
			}
			return { deletedCount: uniqueIds.length };
		});
	}

	/**
	 * Brings a soft-deleted category back, with exactly the products deleted with it (same `deletedAt`). A live
	 * category is returned unchanged (idempotent).
	 *
	 * @param actor - Who is acting.
	 * @param id - The category id.
	 * @returns The live category.
	 * @throws ResourceNotFoundError when no category has `id`, deleted or not.
	 */
	public async restore(actor: ActorContext, id: string): Promise<SampleCategory> {
		return this.transactions.runSystemOperation(CATALOG_WRITE_OPERATION, actor, async ({ db }: TransactionScope): Promise<SampleCategory> => {
			const existing = await db.sampleCategory.findFirst({ where: { id } });
			if (existing === null) {
				throw new ResourceNotFoundError(id);
			}
			if (existing.deletedAt === null) {
				return toSampleCategory(existing);
			}
			const restoredAt = nowEpochMs();
			await db.product.updateMany({ where: { categoryId: id, deletedAt: existing.deletedAt }, data: { deletedAt: null, updatedAt: restoredAt } });
			return toSampleCategory(await db.sampleCategory.update({ where: { id }, data: { deletedAt: null, updatedAt: restoredAt } }));
		});
	}
}

/**
 * Soft-deletes one live category, then its live products with the same `deletedAt`. The category goes first: one
 * that another request already deleted stops here (404, the transaction rolls back) before any product is touched.
 *
 * Principle: one private step shared by `delete` and `deleteMany` (DRY).
 *
 * @param db - The transaction client.
 * @param id - The category id.
 * @throws ResourceNotFoundError when there is no live category with `id`.
 */
async function softDeleteCategory(db: TransactionScope["db"], id: string): Promise<void> {
	const deletedAt = nowEpochMs();
	const { count } = await db.sampleCategory.updateMany({ where: { id, deletedAt: null }, data: { deletedAt, updatedAt: deletedAt } });
	if (count === 0) {
		throw new ResourceNotFoundError(id);
	}
	await db.product.updateMany({ where: { categoryId: id, deletedAt: null }, data: { deletedAt, updatedAt: deletedAt } });
}
