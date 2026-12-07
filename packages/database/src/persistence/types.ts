import type { PaginationInput } from "@kit/core/contracts";

import type { CascadeSoftDeletePorts } from "./cascade-soft-delete";
import type { ListKeyset } from "./list-query/keyset-cursor";
import type { ListOrder } from "./list-query/list-order";

/** Repository list result before the service applies pagination metadata. */
export interface RepositoryListResult<TEntity> {
	readonly items: readonly TEntity[];
	readonly total: number;
	readonly page: number;
	readonly totalPages: number;
	readonly nextCursor: string | null;
	readonly hasNext: boolean;
	readonly hasPrevious: boolean;
	/** `total` is a lower bound: the list counts at most its `countCap` rows (enhancement 2.3). */
	readonly totalIsCapped?: boolean;
}

/** Lifecycle flags shared by resource repositories. */
export interface BaseRepositoryOptions {
	readonly softDelete: boolean;
}

/** Entity-specific mapping and query hooks for {@link BaseRepository}. */
export interface RepositoryPorts<TEntity, TCreate, TUpdate, TQuery extends PaginationInput, TRow, TWhere, TOrderBy, TCreateInput, TUpdateInput, TUpdateWhere, TTransaction> {
	readonly toDomain: (row: TRow) => TEntity;
	readonly toCreateInput: (input: TCreate) => TCreateInput;
	readonly toUpdateInput: (input: TUpdate) => TUpdateInput;
	/** Complete list `where`: soft delete + scope + the query's filter AST + search, mapped column by column. */
	readonly buildListWhere: (query: TQuery) => TWhere;
	/** The query's sort (or the default) mapped to explicit columns, with the unique tie-breaker appended. */
	readonly buildListOrder: (query: TQuery) => ListOrder<TOrderBy>;
	/** Keyset for cursor pagination in the default order; omit to support offset pages only. */
	readonly listKeyset?: ListKeyset<TRow, TWhere>;
	/** `{ AND: [left, right] }` — combines the list `where` with the keyset condition. */
	readonly andWhere: (left: TWhere, right: TWhere) => TWhere;
	readonly buildFindByIdWhere: (id: string) => TWhere;
	/** Finds a row by id regardless of soft-delete state — required when `cascadeSoftDelete` is set. */
	readonly buildFindByIdIncludingDeletedWhere?: (id: string) => TWhere;
	/** Reads `deletedAt` from a persistence row — required when `cascadeSoftDelete` is set. */
	readonly readDeletedAt?: (row: TRow) => number | null;
	/**
	 * The live (not soft-deleted) row with `id`, WITHOUT read-visibility filters
	 * (status, kind, …): the condition `softDelete` applies atomically, and the
	 * read that tells a vanished row (404) from a stale version (409) after an
	 * update matched nothing.
	 */
	readonly buildLiveWhere: (id: string) => TWhere;
	/** Unique `where` for the row with `id` — used by `hardDelete` and the non-cascade `restore`. */
	readonly buildUniqueWhere: (id: string) => TUpdateWhere;
	/**
	 * The CONDITION an update must satisfy, evaluated atomically by the UPDATE
	 * statement itself: the live (non-deleted) row with `id`, plus — for an
	 * optimistically locked entity — `version` equal to the version the caller
	 * read (carried by `input`, so a versioned resource cannot be updated
	 * without one). Zero matched rows → 404 when the row is gone, else 409.
	 */
	readonly buildUpdateWhere: (id: string, input: TUpdate) => TWhere;
	readonly stampUpdate: (data: TUpdateInput) => TUpdateInput;
	readonly stampSoftDelete: () => TUpdateInput;
	readonly stampRestore: () => TUpdateInput;
	readonly cascadeSoftDelete?: CascadeSoftDeletePorts<TTransaction>;
}

/**
 * The Prisma model delegate operations {@link BaseRepository} uses. `TUpdateInput`
 * must be the model's update-MANY input (`Prisma.<Model>UpdateManyMutationInput`,
 * or `Prisma.<Model>UncheckedUpdateManyInput` when a foreign key is written),
 * because updates and soft deletes are conditional `updateMany` statements.
 */
export interface PrismaModelDelegate<TRow, TWhere, TOrderBy, TCreateInput, TUpdateInput, TUpdateWhere, TDeleteWhere = TUpdateWhere> {
	findMany(args: { where: TWhere; take: number; skip?: number; orderBy: TOrderBy[] }): Promise<TRow[]>;
	findFirst(args: { where: TWhere }): Promise<TRow | null>;
	count(args: { where: TWhere }): Promise<number>;
	create(args: { data: TCreateInput }): Promise<TRow>;
	update(args: { where: TUpdateWhere; data: TUpdateInput }): Promise<TRow>;
	updateMany(args: { where: TWhere; data: TUpdateInput }): Promise<{ count: number }>;
	updateManyAndReturn(args: { where: TWhere; data: TUpdateInput }): Promise<TRow[]>;
	delete(args: { where: TDeleteWhere }): Promise<TRow>;
}

/** What a repository's root client must offer: one interactive transaction (Prisma's client has it). */
export interface TransactionalClient<TTransaction> {
	$transaction<TResult>(work: (tx: TTransaction) => Promise<TResult>): Promise<TResult>;
}

/** A root client or an interactive transaction. The `kind` tag is how a repository tells them apart. */
export type RepositoryDb<TRoot extends TransactionalClient<TTransaction>, TTransaction> =
	| { readonly kind: "root"; readonly client: TRoot }
	| { readonly kind: "transaction"; readonly client: TTransaction };

/**
 * Runs `work` on the current transaction client, or opens one transaction when the repository holds the root client.
 * A repository already bound to a transaction must not call `$transaction` again.
 *
 * **How to use:** `await runInRepositoryTransaction(this.db, (tx) => …)`.
 * **Where to use:** repository methods that need several writes to commit together.
 * **Design:** pure helper over the `RepositoryDb` union (no nested transactions).
 */
export function runInRepositoryTransaction<TRoot extends TransactionalClient<TTransaction>, TTransaction, TResult>(
	db: RepositoryDb<TRoot, TTransaction>,
	work: (client: TTransaction) => Promise<TResult>,
): Promise<TResult> {
	if (db.kind === "transaction") {
		return work(db.client);
	}
	return db.client.$transaction((transaction: TTransaction) => work(transaction));
}

/**
 * Picks the model delegate off a client — the root client or an interactive transaction client — e.g.
 * `(db) => db.product`. Bulk mutations run every row through the transaction's delegate so the whole batch commits
 * or rolls back together.
 */
export type PrismaModelDelegateSelector<TRow, TWhere, TOrderBy, TCreateInput, TUpdateInput, TUpdateWhere, TRoot, TTransaction> = (
	db: TRoot | TTransaction,
) => PrismaModelDelegate<TRow, TWhere, TOrderBy, TCreateInput, TUpdateInput, TUpdateWhere>;
