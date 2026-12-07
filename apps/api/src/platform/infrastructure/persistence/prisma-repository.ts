import type { Prisma } from "@prisma/client";
import type { PaginationInput } from "@workspace/shared";

import { BaseRepository, type RepositoryDb as KitRepositoryDb, type RepositoryPorts as KitRepositoryPorts } from "@kit/database";
import type { PrismaService } from "../../../prisma/prisma.service";

// The kit's repository plumbing bound to this product's Prisma client: the root `PrismaService` and Prisma's
// interactive-transaction client. Every Prisma repository extends `PrismaBaseRepository` and takes a `RepositoryDb`.

/** The root client, or the interactive transaction a unit of work opened. */
export type RepositoryDb = KitRepositoryDb<PrismaService, Prisma.TransactionClient>;

/** A repository's hooks, with cascade soft deletes running on Prisma's transaction client. */
export type RepositoryPorts<TEntity, TCreate, TUpdate, TQuery extends PaginationInput, TRow, TWhere, TOrderBy, TCreateInput, TUpdateInput, TUpdateWhere> = KitRepositoryPorts<
	TEntity,
	TCreate,
	TUpdate,
	TQuery,
	TRow,
	TWhere,
	TOrderBy,
	TCreateInput,
	TUpdateInput,
	TUpdateWhere,
	Prisma.TransactionClient
>;

export function rootRepositoryDb(client: PrismaService): RepositoryDb {
	return { kind: "root", client };
}

export function transactionRepositoryDb(client: Prisma.TransactionClient): RepositoryDb {
	return { kind: "transaction", client };
}

/** The kit's base repository over one Prisma model of this product. */
export abstract class PrismaBaseRepository<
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
> extends BaseRepository<TEntity, TCreate, TUpdate, TQuery, TRow, TWhere, TOrderBy, TCreateInput, TUpdateInput, TUpdateWhere, PrismaService, Prisma.TransactionClient> {}
