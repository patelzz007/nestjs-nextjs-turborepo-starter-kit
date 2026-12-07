import { nowEpochMs, type PaginationInput } from "@kit/core/contracts";

import { fetchListPage, mapListResult } from "./list-page";
import { ConcurrentModificationError, RepositoryMisconfiguredError, ResourceNotFoundError } from "./persistence.errors";
import {
	runInRepositoryTransaction,
	type BaseRepositoryOptions,
	type PrismaModelDelegate,
	type PrismaModelDelegateSelector,
	type RepositoryDb,
	type RepositoryListResult,
	type RepositoryPorts,
	type TransactionalClient,
} from "./types";

/**
 * Generic CRUD over one Prisma-shaped model delegate. Every write is race-safe by construction:
 *
 *   - `update` / `softDelete` / `delete` are ONE conditional statement whose
 *     `where` re-checks the row is still live (and, for versioned entities,
 *     still at the version the caller read) — never read-then-write;
 *   - `createMany` / `deleteMany` share the repository's transaction when `db.kind`
 *     is `"transaction"`, and open one transaction when it is the root client.
 *     A failing row rolls the whole batch back.
 *
 * `TRoot` and `TTransaction` are the product's root and interactive-transaction clients (Prisma's `PrismaClient`
 * and `Prisma.TransactionClient`); the product binds them once in an abstract subclass.
 *
 * **How to use:** `class ProductRepository extends AppRepository<Product, …> { constructor(db) { super(db, PRODUCT_PORTS, (client) => client.product, { softDelete: true }) } }`.
 * **Where to use:** the persistence layer of a bounded context, one subclass per aggregate root table.
 * **Design:** abstract base class (Template Method: the CRUD algorithm is fixed, the entity-specific steps are
 * ports — Strategy objects passed in); depends on the delegate and transaction abstractions, not on Prisma
 * (Dependency Inversion); open for new entities without modification (Open/Closed).
 */
export abstract class BaseRepository<
	TEntity,
	TCreate,
	TUpdate,
	TQuery extends PaginationInput,
	TRow,
	TWhere,
	TOrderBy,
	TCreateInput,
	TUpdateInput,
	TUpdateWhere,
	TRoot extends TransactionalClient<TTransaction>,
	TTransaction,
> {
	/** The model delegate on the repository's own client (root or transaction). */
	protected readonly delegate: PrismaModelDelegate<TRow, TWhere, TOrderBy, TCreateInput, TUpdateInput, TUpdateWhere>;
	/** The root client or the interactive transaction this repository is bound to. */
	protected readonly db: RepositoryDb<TRoot, TTransaction>;
	/** The entity-specific mapping and query hooks. */
	protected readonly ports: RepositoryPorts<TEntity, TCreate, TUpdate, TQuery, TRow, TWhere, TOrderBy, TCreateInput, TUpdateInput, TUpdateWhere, TTransaction>;
	/** Lifecycle flags (soft delete on or off). */
	protected readonly options: BaseRepositoryOptions;
	private readonly _delegateOf: PrismaModelDelegateSelector<TRow, TWhere, TOrderBy, TCreateInput, TUpdateInput, TUpdateWhere, TRoot, TTransaction>;

	/**
	 * Binds the repository to a client, its ports, the delegate selector and its lifecycle options.
	 *
	 * **How to use:** `super(db, ports, (client) => client.product, { softDelete: true })` from the subclass.
	 * **Where to use:** a concrete repository's constructor.
	 * **Design:** constructor injection of every collaborator (Dependency Inversion).
	 */
	public constructor(
		db: RepositoryDb<TRoot, TTransaction>,
		ports: RepositoryPorts<TEntity, TCreate, TUpdate, TQuery, TRow, TWhere, TOrderBy, TCreateInput, TUpdateInput, TUpdateWhere, TTransaction>,
		delegateOf: PrismaModelDelegateSelector<TRow, TWhere, TOrderBy, TCreateInput, TUpdateInput, TUpdateWhere, TRoot, TTransaction>,
		options: BaseRepositoryOptions,
	) {
		this.db = db;
		this.ports = ports;
		this._delegateOf = delegateOf;
		this.options = options;
		this.delegate = delegateOf(db.client);
	}

	/**
	 * Inserts one row and returns it as a domain entity.
	 *
	 * **How to use:** `const product = await repository.create(input)`.
	 * **Where to use:** a create command handler.
	 * **Design:** port-mapped insert (the entity decides its own create input).
	 */
	public async create(input: TCreate): Promise<TEntity> {
		const row = await this.delegate.create({ data: this.ports.toCreateInput(input) });
		return this.ports.toDomain(row);
	}

	/**
	 * Creates every row in one transaction (all or nothing), returning them in input order.
	 *
	 * **How to use:** `const products = await repository.createMany(inputs)`.
	 * **Where to use:** bulk-create command handlers and imports.
	 * **Design:** atomic batch (one transaction; joins the caller's when already bound to one).
	 */
	public async createMany(inputs: readonly TCreate[]): Promise<readonly TEntity[]> {
		if (inputs.length === 0) {
			return [];
		}
		const rows: TRow[] = await runInRepositoryTransaction(this.db, async (transaction): Promise<TRow[]> => {
			const delegate = this._delegateOf(transaction);
			const created: TRow[] = [];
			for (const input of inputs) {
				created.push(await delegate.create({ data: this.ports.toCreateInput(input) }));
			}
			return created;
		});
		return rows.map((row: TRow): TEntity => this.ports.toDomain(row));
	}

	/**
	 * Deletes every id in one transaction (all or nothing). A missing or
	 * already-deleted id fails the whole batch with a 404 for that id. Duplicate
	 * ids count once; the result is the number of rows actually deleted.
	 *
	 * **How to use:** `const deleted = await repository.deleteMany(ids)`.
	 * **Where to use:** bulk-delete command handlers.
	 * **Design:** atomic batch reusing the single-row delete step (DRY).
	 */
	public async deleteMany(ids: readonly string[]): Promise<number> {
		const uniqueIds: string[] = [...new Set(ids)];
		if (uniqueIds.length === 0) {
			return 0;
		}
		await runInRepositoryTransaction(this.db, async (transaction): Promise<void> => {
			for (const id of uniqueIds) {
				await this.deleteWithin(transaction, id);
			}
		});
		return uniqueIds.length;
	}

	/**
	 * The visible row with `id` as a domain entity, or `null`.
	 *
	 * **How to use:** `const product = await repository.findById(id)`.
	 * **Where to use:** query handlers and pre-checks in command handlers.
	 * **Design:** port-built `where` (visibility rules stay with the entity).
	 */
	public async findById(id: string): Promise<TEntity | null> {
		const row = await this.delegate.findFirst({ where: this.ports.buildFindByIdWhere(id) });
		return row === null ? null : this.ports.toDomain(row);
	}

	/**
	 * One page of the list (offset or keyset), mapped to domain entities.
	 *
	 * **How to use:** `const page = await repository.list(query)`.
	 * **Where to use:** list query handlers.
	 * **Design:** delegates paging to {@link fetchListPage} (Single Responsibility); filter and order come from the ports.
	 */
	public async list(query: TQuery): Promise<RepositoryListResult<TEntity>> {
		const result = await fetchListPage<TWhere, TOrderBy, TRow>(query, {
			where: this.ports.buildListWhere(query),
			order: this.ports.buildListOrder(query),
			keyset: this.ports.listKeyset,
			and: (left, right) => this.ports.andWhere(left, right),
			count: (where) => this.delegate.count({ where }),
			findMany: (args) => this.delegate.findMany(args),
		});
		return mapListResult(result, (row: TRow) => this.ports.toDomain(row));
	}

	/**
	 * One conditional `UPDATE … RETURNING`: it only applies while the row still
	 * matches {@link RepositoryPorts.buildUpdateWhere} (live, and at the expected
	 * version for versioned entities). When nothing matched, a follow-up read
	 * tells the two failures apart: the row is gone (404) or another request
	 * changed it first (409).
	 *
	 * **How to use:** `const product = await repository.update(id, { ...changes, version })`.
	 * **Where to use:** update command handlers.
	 * **Design:** optimistic concurrency in one statement (race-safe by construction, never read-then-write).
	 */
	public async update(id: string, input: TUpdate): Promise<TEntity> {
		const rows: TRow[] = await this.delegate.updateManyAndReturn({
			where: this.ports.buildUpdateWhere(id, input),
			data: this.ports.stampUpdate(this.ports.toUpdateInput(input)),
		});
		const updated: TRow | undefined = rows.at(0);
		if (updated !== undefined) {
			return this.ports.toDomain(updated);
		}
		const current = await this.delegate.findFirst({ where: this.ports.buildLiveWhere(id) });
		if (current === null) {
			throw new ResourceNotFoundError(id);
		}
		throw new ConcurrentModificationError(id);
	}

	/**
	 * Deletes one row: soft (with the cascade, in one transaction) or hard, per the repository options.
	 *
	 * **How to use:** `await repository.delete(id)`.
	 * **Where to use:** delete command handlers (prefer this over `softDelete` / `hardDelete`).
	 * **Design:** one entry point whose behaviour is chosen by configuration (callers never pick the delete kind).
	 */
	public async delete(id: string): Promise<void> {
		if (!this.options.softDelete) {
			await this.hardDelete(id);
			return;
		}
		if (this.ports.cascadeSoftDelete === undefined) {
			await this.softDelete(id);
			return;
		}
		await runInRepositoryTransaction(this.db, async (transaction): Promise<void> => {
			await this.deleteWithin(transaction, id);
		});
	}

	/**
	 * Removes the row with `id` for good; refused on a soft-delete repository.
	 *
	 * **How to use:** `await repository.hardDelete(id)`.
	 * **Where to use:** only repositories configured with `softDelete: false` (join tables, ephemeral rows).
	 * **Design:** guarded operation (a soft-delete entity can never be hard-deleted by mistake).
	 */
	public async hardDelete(id: string): Promise<void> {
		if (this.options.softDelete) {
			throw new RepositoryMisconfiguredError("hardDelete is disabled when softDelete is enabled");
		}
		await this.delegate.delete({
			where: this.ports.buildUniqueWhere(id),
		});
	}

	/**
	 * Stamps the live row with `id` as deleted in one conditional statement; 404 when it is missing or already deleted.
	 *
	 * **How to use:** `await repository.softDelete(id)`.
	 * **Where to use:** soft-delete repositories without a cascade (otherwise use `delete`).
	 * **Design:** guarded, conditional single statement (race-safe).
	 */
	public async softDelete(id: string): Promise<void> {
		if (!this.options.softDelete) {
			throw new RepositoryMisconfiguredError("softDelete is disabled for this repository");
		}
		await this.softDeleteRow(this.delegate, id);
	}

	/**
	 * Brings a soft-deleted row (and, with a cascade, exactly the children deleted with it) back.
	 *
	 * **How to use:** `const product = await repository.restore(id)`.
	 * **Where to use:** restore command handlers.
	 * **Design:** idempotent (a live row is returned unchanged); the cascade restores in one transaction.
	 */
	public async restore(id: string): Promise<TEntity> {
		if (!this.options.softDelete) {
			throw new RepositoryMisconfiguredError("softDelete is disabled for this repository");
		}
		if (this.ports.cascadeSoftDelete !== undefined) {
			const cascade = this.ports.cascadeSoftDelete;
			const buildFindByIdIncludingDeletedWhere = this.ports.buildFindByIdIncludingDeletedWhere;
			const readDeletedAt = this.ports.readDeletedAt;
			if (buildFindByIdIncludingDeletedWhere === undefined || readDeletedAt === undefined) {
				throw new RepositoryMisconfiguredError("cascadeSoftDelete requires buildFindByIdIncludingDeletedWhere and readDeletedAt ports");
			}
			const existing = await this.delegate.findFirst({ where: buildFindByIdIncludingDeletedWhere(id) });
			if (existing === null) {
				throw new ResourceNotFoundError(id);
			}
			const deletedAt = readDeletedAt(existing);
			if (deletedAt === null) {
				return this.ports.toDomain(existing);
			}
			await runInRepositoryTransaction(this.db, async (transaction): Promise<void> => {
				await cascade.restoreChildren({ parentId: id, deletedAt, transaction });
				await cascade.restoreParent({ parentId: id, transaction });
			});
			const restored = await this.delegate.findFirst({ where: this.ports.buildFindByIdWhere(id) });
			if (restored === null) {
				throw new ResourceNotFoundError(id);
			}
			return this.ports.toDomain(restored);
		}
		const row = await this.delegate.update({
			where: this.ports.buildUniqueWhere(id),
			data: this.ports.stampRestore(),
		});
		return this.ports.toDomain(row);
	}

	/**
	 * Deletes one row inside the caller's transaction, with the configured soft-delete cascade.
	 *
	 * **Design:** private step shared by `delete` and `deleteMany` (DRY).
	 */
	private async deleteWithin(transaction: TTransaction, id: string): Promise<void> {
		if (!this.options.softDelete) {
			await this._delegateOf(transaction).delete({ where: this.ports.buildUniqueWhere(id) });
			return;
		}
		const cascade = this.ports.cascadeSoftDelete;
		if (cascade === undefined) {
			await this.softDeleteRow(this._delegateOf(transaction), id);
			return;
		}
		// Parent first: a parent another request already deleted stops here
		// (404, rollback) before any child row is touched. One `deletedAt` is
		// shared with the children so `restore` can find exactly this cascade.
		const deletedAt: number = nowEpochMs();
		const deletedParents: number = await cascade.softDeleteParent({ parentId: id, deletedAt, transaction });
		if (deletedParents === 0) {
			throw new ResourceNotFoundError(id);
		}
		await cascade.softDeleteChildren({ parentId: id, deletedAt, transaction });
	}

	/**
	 * The conditional soft-delete statement on `delegate`; 404 when no live row matched.
	 *
	 * **Design:** private step shared by `softDelete` and `deleteWithin` (DRY).
	 */
	private async softDeleteRow(delegate: PrismaModelDelegate<TRow, TWhere, TOrderBy, TCreateInput, TUpdateInput, TUpdateWhere>, id: string): Promise<void> {
		const result = await delegate.updateMany({
			where: this.ports.buildLiveWhere(id),
			data: this.ports.stampSoftDelete(),
		});
		if (result.count === 0) {
			throw new ResourceNotFoundError(id);
		}
	}
}
